import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { CancelDto, RecordsQuery } from '../penalties/penalty.dto';
import { IncentiveDto } from './incentive.dto';
import { IncentivesService } from './incentives.service';

/** `/hr/incentives`: grant, approve or cancel an employee's incentive. Never deleted. */
@RequirePermission('hr')
@Controller('hr/incentives')
export class IncentivesController {
  constructor(private readonly incentives: IncentivesService) {}

  @Get() async list(@Actor() actor: Session, @Query() query: RecordsQuery) {
    return ResponseUtil.paginated(await this.incentives.list(actor.tenantId, query));
  }

  @Post() create(@Actor() actor: Session, @Body() input: IncentiveDto) {
    return this.incentives.create(actor, input);
  }

  @Post(':id/approve') @HttpCode(200) approve(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.incentives.approve(actor, id);
  }

  @Post(':id/cancel') @HttpCode(200) cancel(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CancelDto,
  ) {
    return this.incentives.cancel(actor, id, input.reason);
  }
}
