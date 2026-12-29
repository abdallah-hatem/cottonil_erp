import { HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ListItem, ListItemInput, ListItemUpdate, Paginated } from '@cottonil/shared';
import { audit, auditEdit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import {
  assertSelectable,
  changes,
  eitherName,
  listItemSelect,
  nameKeys,
  nameTaken,
} from './list-names.pure';

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;
type Select = Record<string, true>;
/** The part of a list model's Prisma delegate used here (Department, PayItemType). */
interface ListDelegate {
  findMany(args: {
    where: Where;
    orderBy: object[];
    select: Select;
    take?: number;
    skip?: number;
  }): Promise<Row[]>;
  count(args: { where: Where }): Promise<number>;
  findUnique(args: {
    where: { id: string; tenantId: string };
    select: Select;
  }): Promise<Row | null>;
  findFirst(args: { where: Where; select: Select }): Promise<Row | null>;
  aggregate(args: {
    where: Where;
    _max: { sortOrder: true };
  }): Promise<{ _max: { sortOrder: number | null } }>;
  create(args: { data: Row; select: Select }): Promise<Row>;
  update(args: {
    where: { id: string; tenantId: string };
    data: Row;
    select: Select;
  }): Promise<Row>;
}
type Client = DatabaseService | Prisma.TransactionClient;

/** What makes one list differ from another; departments need only the first three. */
export interface ListConfig<T extends ListItem> {
  /** The model's delegate on a client (`(c) => c.department`). */
  delegate: (client: Client) => unknown;
  /** Audit action prefix: `hr.department` → `hr.department.created`. */
  audit: string;
  /** Error-code prefix: `DEPARTMENT` → `DEPARTMENT_NAME_EN_TAKEN`. */
  code: string;
  /** Columns beyond `ListItem`'s that reach a response (a pay item type's kind and default). */
  select?: Select;
  /** Columns a name is unique within (a pay item type's kind); without it, the whole list. */
  uniqueWithin?: readonly string[];
  /** A row as the API returns it (BigInt piastres → number). */
  toItem?: (row: Row) => T;
  /** Fields as the database stores them (number piastres → BigInt). */
  toData?: (data: Row) => Row;
}

/** Ordered by position, then English name (§4); the id keeps pages stable. */
const order = [{ sortOrder: 'asc' }, { nameEn: 'asc' }, { id: 'asc' }];

/**
 * One managed list (§4) — departments, pay addition / deduction types. A subclass gives its
 * `ListConfig`. Each tenant has its own list: every read and write is scoped to one `tenantId`.
 * Names are unique per language after the §3 fold (within the tenant and `uniqueWithin`), across
 * shown and hidden items; the database's unique `fold_en` / `fold_ar` indexes are the last word, the
 * check here names the language. Writes run under a per-tenant, per-list advisory lock, so the
 * check, the "goes last" position and the write cannot interleave with another write to that list.
 */
export abstract class ListItemsRepository<T extends ListItem = ListItem> {
  private readonly select: Select;

  protected constructor(
    protected readonly db: DatabaseService,
    private readonly config: ListConfig<T>,
  ) {
    this.select = { ...listItemSelect, ...config.select };
  }

  protected list(client: Client = this.db) {
    return this.config.delegate(client) as ListDelegate;
  }

  protected toItem(row: Row): T {
    return this.config.toItem ? this.config.toItem(row) : (row as unknown as T);
  }

  private toData(data: Row): Row {
    const defined = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    return this.config.toData ? this.config.toData(defined) : defined;
  }

  /** The tenant's whole list in order (a form's choices), narrowed by `where` (a pay item type's kind). */
  async all(tenantId: string, includeHidden: boolean, where: Where = {}): Promise<T[]> {
    const rows = await this.list().findMany({
      where: { ...where, ...(includeHidden ? {} : { isActive: true }), tenantId },
      orderBy: order,
      select: this.select,
    });
    return rows.map((row) => this.toItem(row));
  }

  /** One page in order, searched by either name (`eitherName`). */
  async page(query: {
    tenantId: string;
    includeHidden: boolean;
    page: number;
    limit: number;
    q?: string;
    where?: Where;
  }): Promise<Paginated<T>> {
    const { tenantId, includeHidden, page, limit } = query;
    const where: Where = {
      ...query.where,
      ...(includeHidden ? {} : { isActive: true }),
      ...eitherName(query.q),
      tenantId,
    };
    const [total, data] = await this.db.$transaction(
      async (tx) =>
        Promise.all([
          this.list(tx).count({ where }),
          this.list(tx).findMany({
            where,
            orderBy: order,
            select: this.select,
            take: limit,
            skip: (page - 1) * limit,
          }),
        ]),
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data: data.map((row) => this.toItem(row)),
    };
  }

  /** Adds an item; without a position it goes last. `input` carries the list's own fields too. */
  async create(actor: TenantActor, input: ListItemInput & Partial<T>): Promise<T> {
    const keys = nameKeys(input);
    const { tenantId } = actor;
    return this.write(tenantId, async (tx) => {
      await this.refuseTaken(tx, tenantId, keys, this.scope(input));
      const last = await this.list(tx).aggregate({
        where: { tenantId },
        _max: { sortOrder: true },
      });
      const sortOrder = input.sortOrder ?? (last._max.sortOrder ?? 0) + 1;
      const item = this.toItem(
        await this.list(tx).create({
          // The tenant last, so nothing in the input can move the item to another tenant.
          data: { ...this.toData({ ...input, sortOrder } as Row), tenantId },
          select: this.select,
        }),
      );
      await audit(tx, actor, `${this.config.audit}.created`, item.id);
      return item;
    });
  }

  /** Rename, reorder, hide or show (and the list's own fields). A save that changes nothing writes nothing. */
  async update(actor: TenantActor, id: string, input: ListItemUpdate & Partial<T>): Promise<T> {
    const keys = nameKeys(input);
    const { tenantId } = actor;
    return this.write(tenantId, async (tx) => {
      const row = await this.list(tx).findUnique({ where: { id, tenantId }, select: this.select });
      if (!row) throw new HttpException('NOT_FOUND', 404);
      const item = this.toItem(row);
      if (!changes(item, input)) return item;
      await this.refuseTaken(tx, tenantId, keys, this.scope(item), id);
      const updated = this.toItem(
        await this.list(tx).update({
          where: { id, tenantId },
          data: { ...this.toData({ ...input } as Row), tenantId },
          select: this.select,
        }),
      );
      await auditEdit(tx, actor, `${this.config.audit}.updated`, id, item, updated);
      return updated;
    });
  }

  /**
   * The tenant's items with these ids (unknown ids and other tenants' are left out), inside the
   * caller's transaction or not.
   */
  async byIds(tenantId: string, ids: readonly string[], client: Client = this.db): Promise<T[]> {
    if (!ids.length) return [];
    const rows = await this.list(client).findMany({
      where: { tenantId, id: { in: [...new Set(ids)] } },
      orderBy: order,
      select: this.select,
    });
    return rows.map((row) => this.toItem(row));
  }

  /**
   * For a new record pointing at an item, inside the caller's transaction: 400 when the item is
   * unknown, another tenant's or hidden (§4).
   */
  async requireSelectable(
    tx: Prisma.TransactionClient,
    tenantId: string,
    id: string,
  ): Promise<void> {
    const row = await this.list(tx).findUnique({ where: { id, tenantId }, select: this.select });
    assertSelectable(this.config.code, row && this.toItem(row));
  }

  /** The values of `uniqueWithin` on an item: the part of the list its names must be unique in. */
  private scope(item: object): Where {
    const values = item as Row;
    return Object.fromEntries((this.config.uniqueWithin ?? []).map((c) => [c, values[c]]));
  }

  private async refuseTaken(
    tx: Prisma.TransactionClient,
    tenantId: string,
    keys: { en?: string; ar?: string },
    scope: Where,
    id?: string,
  ) {
    for (const language of ['en', 'ar'] as const) {
      const key = keys[language];
      if (key === undefined) continue;
      const fold = language === 'en' ? { foldEn: key } : { foldAr: key };
      const clash = await this.list(tx).findFirst({
        where: { ...scope, ...fold, ...(id ? { id: { not: id } } : {}), tenantId },
        select: { id: true },
      });
      if (clash) throw nameTaken(this.config.code, language);
    }
  }

  private async write<T>(
    tenantId: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.db.$transaction(async (tx) => {
        const lock = `list:${tenantId}:${this.config.code}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`;
        return work(tx);
      });
    } catch (err) {
      // The unique fold indexes, should a write ever get past the check above.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const target = JSON.stringify(err.meta?.target ?? '');
        throw nameTaken(this.config.code, /fold_ar|foldAr/.test(target) ? 'ar' : 'en');
      }
      throw err;
    }
  }
}
