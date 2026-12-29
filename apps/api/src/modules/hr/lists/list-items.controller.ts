import { Body, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { CreateListItemDto, ListItemsQuery, UpdateListItemDto } from './list-item.dto';
import type { ListItemsService } from './list-items.service';

/**
 * The routes every managed list has: `GET`, `POST`, `PATCH :id`. No `DELETE` (§4): an item is
 * hidden. A list's controller extends this with `@Controller(path)` and its permission.
 */
export abstract class ListItemsController {
  protected constructor(private readonly service: ListItemsService) {}

  @Get() async read(@Actor() actor: Session, @Query() query: ListItemsQuery) {
    const result = await this.service.read(actor.tenantId, query);
    return Array.isArray(result) ? result : ResponseUtil.paginated(result);
  }

  @Post() create(@Actor() actor: Session, @Body() input: CreateListItemDto) {
    return this.service.create(actor, input);
  }

  @Patch(':id') update(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdateListItemDto,
  ) {
    return this.service.update(actor, id, input);
  }
}
