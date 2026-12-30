import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { CancelDto, LevelQuery, PenaltyDto, RecordsQuery } from './penalty.dto';
import { PenaltiesService } from './penalties.service';

/** `/hr/penalties`: record, approve or cancel an employee's penalty. Never deleted. */
@RequirePermission('hr')
@Controller('hr/penalties')
export class PenaltiesController {
  constructor(private readonly penalties: PenaltiesService) {}

  @Get() async list(@Actor() actor: Session, @Query() query: RecordsQuery) {
    return ResponseUtil.paginated(await this.penalties.list(actor.tenantId, query));
  }

  /** The level, action and days a penalty would get if recorded now. */
  @Get('level') level(@Actor() actor: Session, @Query() query: LevelQuery) {
    return this.penalties.preview(actor.tenantId, query);
  }

  @Post() create(@Actor() actor: Session, @Body() input: PenaltyDto) {
    return this.penalties.create(actor, input);
  }

  @Post(':id/approve') @HttpCode(200) approve(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.penalties.approve(actor, id);
  }

  @Post(':id/cancel') @HttpCode(200) cancel(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CancelDto,
  ) {
    return this.penalties.cancel(actor, id, input.reason);
  }
}
