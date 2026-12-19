import { HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ListItem, ListItemUpdate, Paginated } from '@cottonil/shared';
import { searchKey } from '@cottonil/shared';
import { audit } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import { literal } from '../employees/employee-search';
import { assertSelectable, changes, listItemSelect, nameKeys, nameTaken } from './list-names.pure';

type Fold = string | { contains: string };
interface ListWhere {
  id?: string | { not: string };
  isActive?: boolean;
  OR?: ({ foldEn: Fold } | { foldAr: Fold })[];
}
type Select = typeof listItemSelect;
/** The part of a list model's Prisma delegate used here (Department, and the next lists). */
interface ListDelegate {
  findMany(args: {
    where: ListWhere;
    orderBy: object[];
    select: Select;
    take?: number;
    skip?: number;
  }): Promise<ListItem[]>;
  count(args: { where: ListWhere }): Promise<number>;
  findUnique(args: { where: { id: string }; select: Select }): Promise<ListItem | null>;
  findFirst(args: { where: ListWhere; select: Select }): Promise<ListItem | null>;
  aggregate(args: { _max: { sortOrder: true } }): Promise<{ _max: { sortOrder: number | null } }>;
  create(args: {
    data: { nameEn: string; nameAr: string; sortOrder: number };
    select: Select;
  }): Promise<ListItem>;
  update(args: { where: { id: string }; data: ListItemUpdate; select: Select }): Promise<ListItem>;
}
type Client = DatabaseService | Prisma.TransactionClient;

/** Ordered by position, then English name (§4); the id keeps pages stable. */
const order = [{ sortOrder: 'asc' }, { nameEn: 'asc' }, { id: 'asc' }];

/**
 * One managed list (§4) — departments now, pay addition / deduction types next. A subclass names its
 * model's delegate, its audit action prefix (`hr.department` → `hr.department.created`) and its
 * error-code prefix (`DEPARTMENT`). Names are unique per language after the §3 fold, across shown
 * and hidden items; the database's unique `fold_en` / `fold_ar` indexes are the last word, the
 * check here names the language. Writes run under a per-list advisory lock, so the check, the
 * "goes last" position and the write cannot interleave with another write to the same list.
 */
export abstract class ListItemsRepository {
  protected constructor(
    protected readonly db: DatabaseService,
    private readonly config: {
      delegate: (client: Client) => unknown;
      audit: string;
      code: string;
    },
  ) {}

  private list(client: Client = this.db) {
    return this.config.delegate(client) as ListDelegate;
  }

  /** The whole list in order (a form's choices). */
  all(includeHidden: boolean): Promise<ListItem[]> {
    return this.list().findMany({
      where: includeHidden ? {} : { isActive: true },
      orderBy: order,
      select: listItemSelect,
    });
  }

  /** One page in order, searched by either name with the §3 fold. */
  async page(query: {
    includeHidden: boolean;
    page: number;
    limit: number;
    q?: string;
  }): Promise<Paginated<ListItem>> {
    const { includeHidden, page, limit } = query;
    const key = searchKey(query.q ?? '');
    const where: ListWhere = {
      ...(includeHidden ? {} : { isActive: true }),
      ...(key
        ? {
            OR: [{ foldEn: { contains: literal(key) } }, { foldAr: { contains: literal(key) } }],
          }
        : {}),
    };
    const [total, data] = await this.db.$transaction(
      async (tx) =>
        Promise.all([
          this.list(tx).count({ where }),
          this.list(tx).findMany({
            where,
            orderBy: order,
            select: listItemSelect,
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
      data,
    };
  }

  async create(
    actorId: string,
    input: { nameEn: string; nameAr: string; sortOrder?: number },
  ): Promise<ListItem> {
    const keys = nameKeys(input);
    return this.write(async (tx) => {
      await this.refuseTaken(tx, keys);
      const sortOrder =
        input.sortOrder ??
        ((await this.list(tx).aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0) + 1;
      const item = await this.list(tx).create({
        data: { nameEn: input.nameEn, nameAr: input.nameAr, sortOrder },
        select: listItemSelect,
      });
      await audit(tx, actorId, `${this.config.audit}.created`, item.id);
      return item;
    });
  }

  /** Rename, reorder, hide or show. A save that changes nothing writes nothing. */
  async update(actorId: string, id: string, input: ListItemUpdate): Promise<ListItem> {
    const keys = nameKeys(input);
    return this.write(async (tx) => {
      const item = await this.list(tx).findUnique({ where: { id }, select: listItemSelect });
      if (!item) throw new HttpException('NOT_FOUND', 404);
      if (!changes(item, input)) return item;
      await this.refuseTaken(tx, keys, id);
      const updated = await this.list(tx).update({
        where: { id },
        data: input,
        select: listItemSelect,
      });
      await audit(tx, actorId, `${this.config.audit}.updated`, id);
      return updated;
    });
  }

  /**
   * For a new record pointing at an item, inside the caller's transaction: 400 when the item is
   * unknown or hidden (§4).
   */
  async requireSelectable(tx: Prisma.TransactionClient, id: string): Promise<void> {
    assertSelectable(
      this.config.code,
      await this.list(tx).findUnique({ where: { id }, select: listItemSelect }),
    );
  }

  private async refuseTaken(
    tx: Prisma.TransactionClient,
    keys: { en?: string; ar?: string },
    id?: string,
  ) {
    for (const language of ['en', 'ar'] as const) {
      const key = keys[language];
      if (key === undefined) continue;
      const fold = language === 'en' ? { foldEn: key } : { foldAr: key };
      const clash = await this.list(tx).findFirst({
        where: { OR: [fold], ...(id ? { id: { not: id } } : {}) },
        select: listItemSelect,
      });
      if (clash) throw nameTaken(this.config.code, language);
    }
  }

  private async write<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(async (tx) => {
        const lock = 'list:' + this.config.code;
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
