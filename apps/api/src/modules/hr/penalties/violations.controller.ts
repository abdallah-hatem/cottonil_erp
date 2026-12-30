import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { ListItemsQuery } from '../lists/list-item.dto';
import { CreateViolationDto, UpdateViolationDto } from './penalty.dto';
import { ViolationsService } from './violations.service';

/** `/hr/violations`: HR's penalty rules. Hidden, never deleted. */
@RequirePermission('hr')
@Controller('hr/violations')
export class ViolationsController {
  constructor(private readonly violations: ViolationsService) {}

  @Get() async read(@Actor() actor: Session, @Query() query: ListItemsQuery) {
    const result = await this.violations.read(actor.tenantId, query);
    return Array.isArray(result) ? result : ResponseUtil.paginated(result);
  }

  @Post() create(@Actor() actor: Session, @Body() input: CreateViolationDto) {
    return this.violations.add(actor, input);
  }

  @Patch(':id') update(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdateViolationDto,
  ) {
    return this.violations.change(actor, id, input);
  }
}
