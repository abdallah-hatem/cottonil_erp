import type { ListItem, Paginated } from '@cottonil/shared';
import type { CreateListItemDto, ListItemsQuery, UpdateListItemDto } from './list-item.dto';
import { wantsPage } from './list-item.dto';
import type { ListItemsRepository } from './list-items.repository';

/**
 * A managed list's operations (§4): read whole or by page, add, and change (rename, reorder, hide,
 * show). Never delete. A new list subclasses this with its own repository.
 */
export abstract class ListItemsService {
  protected constructor(protected readonly items: ListItemsRepository) {}

  /** The whole ordered list, or one page when the query asks for one. */
  read(query: ListItemsQuery): Promise<ListItem[] | Paginated<ListItem>> {
    const includeHidden = query.includeHidden ?? false;
    if (!wantsPage(query)) return this.items.all(includeHidden);
    return this.items.page({
      includeHidden,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      q: query.q,
    });
  }

  create(actorId: string, input: CreateListItemDto): Promise<ListItem> {
    return this.items.create(actorId, input);
  }

  update(actorId: string, id: string, input: UpdateListItemDto): Promise<ListItem> {
    return this.items.update(actorId, id, input);
  }
}
