import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { ListItemsQuery } from '../lists/list-item.dto';
import { CreateIncentiveTypeDto, UpdateIncentiveTypeDto } from './incentive.dto';
import { IncentiveTypesService } from './incentive-types.service';

/** `/hr/incentive-types`: HR's incentive rules. Hidden, never deleted. */
@RequirePermission('hr')
@Controller('hr/incentive-types')
export class IncentiveTypesController {
  constructor(private readonly types: IncentiveTypesService) {}

  @Get() async read(@Actor() actor: Session, @Query() query: ListItemsQuery) {
    const result = await this.types.read(actor.tenantId, query);
    return Array.isArray(result) ? result : ResponseUtil.paginated(result);
  }

  @Post() create(@Actor() actor: Session, @Body() input: CreateIncentiveTypeDto) {
    return this.types.add(actor, input);
  }

  @Patch(':id') update(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdateIncentiveTypeDto,
  ) {
    return this.types.change(actor, id, input);
  }
}
