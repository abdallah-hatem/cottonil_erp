import type { ListItem, ListItemInput, ListItemUpdate, Paginated } from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import type { ListItemsQuery } from './list-item.dto';
import { wantsPage } from './list-item.dto';
import type { ListItemsRepository } from './list-items.repository';

/**
 * A managed list's operations (§4): read whole or by page, add, and change (rename, reorder, hide,
 * show). Never delete. A new list subclasses this with its own repository.
 */
export abstract class ListItemsService<T extends ListItem = ListItem> {
  protected constructor(protected readonly items: ListItemsRepository<T>) {}

  /**
   * The tenant's whole ordered list, or one page when the query asks for one. `where` narrows either
   * (a pay item type's kind).
   */
  read(
    tenantId: string,
    query: ListItemsQuery,
    where: Record<string, unknown> = {},
  ): Promise<T[] | Paginated<T>> {
    const includeHidden = query.includeHidden ?? false;
    if (!wantsPage(query)) return this.items.all(tenantId, includeHidden, where);
    return this.items.page({
      tenantId,
      includeHidden,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      q: query.q,
      where,
    });
  }

  create(actor: TenantActor, input: ListItemInput & Partial<T>): Promise<T> {
    return this.items.create(actor, input);
  }

  update(actor: TenantActor, id: string, input: ListItemUpdate & Partial<T>): Promise<T> {
    return this.items.update(actor, id, input);
  }
}
