import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { CreatePayItemTypeDto, PayItemTypesQuery, UpdatePayItemTypeDto } from './pay-item-type.dto';
import { PayItemTypesService } from './pay-item-types.service';

/**
 * `/hr/payroll/item-types` (§4): payroll adds, renames, reorders, hides and shows pay addition and
 * deduction types, and sets their default amounts. The kind is fixed at creation. No DELETE. Its own
 * routes rather than `ListItemsController`'s, because its bodies and query carry the kind.
 */
@RequirePermission('payroll')
@Controller('hr/payroll/item-types')
export class PayItemTypesController {
  constructor(private readonly types: PayItemTypesService) {}

  @Get() async read(@Actor() actor: Session, @Query() query: PayItemTypesQuery) {
    const result = await this.types.list(actor.tenantId, query);
    return Array.isArray(result) ? result : ResponseUtil.paginated(result);
  }

  @Post() create(@Actor() actor: Session, @Body() input: CreatePayItemTypeDto) {
    return this.types.create(actor, input);
  }

  @Patch(':id') update(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdatePayItemTypeDto,
  ) {
    return this.types.change(actor, id, input);
  }
}
