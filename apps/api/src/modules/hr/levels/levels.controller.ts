import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { CreateListItemDto, ListItemsQuery, UpdateListItemDto } from '../lists/list-item.dto';
import { PayRulesDto } from '../rules/pay-rules.dto';
import { IncentiveValueDto, ScaleDto } from './level.dto';
import { LevelsService } from './levels.service';

/**
 * `/hr/levels`: HR's employee levels and each level's own rules. A level is hidden, never deleted;
 * each override is removed with DELETE to follow the company default again.
 */
@RequirePermission('hr')
@Controller('hr/levels')
export class LevelsController {
  constructor(private readonly levels: LevelsService) {}

  @Get() async read(@Actor() actor: Session, @Query() query: ListItemsQuery) {
    const result = await this.levels.read(actor.tenantId, query);
    return Array.isArray(result) ? result : ResponseUtil.paginated(result);
  }

  @Post() create(@Actor() actor: Session, @Body() input: CreateListItemDto) {
    return this.levels.create(actor, input);
  }

  @Patch(':id') update(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdateListItemDto,
  ) {
    return this.levels.update(actor, id, input);
  }

  @Get(':id/rules') rules(@Actor() actor: Session, @Param('id', ParseUUIDPipe) id: string) {
    return this.levels.rules(actor.tenantId, id);
  }

  @Put(':id/pay-rules') setPayRules(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: PayRulesDto,
  ) {
    return this.levels.setPayRules(actor, id, input);
  }

  @Delete(':id/pay-rules') clearPayRules(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.levels.setPayRules(actor, id, null);
  }

  @Put(':id/penalties/:violationId') setScale(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('violationId', ParseUUIDPipe) violationId: string,
    @Body() input: ScaleDto,
  ) {
    return this.levels.setScale(actor, id, violationId, input.levels);
  }

  @Delete(':id/penalties/:violationId') clearScale(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('violationId', ParseUUIDPipe) violationId: string,
  ) {
    return this.levels.setScale(actor, id, violationId, null);
  }

  @Put(':id/incentives/:typeId') setIncentive(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('typeId', ParseUUIDPipe) typeId: string,
    @Body() input: IncentiveValueDto,
  ) {
    return this.levels.setIncentive(actor, id, typeId, input.value);
  }

  @Delete(':id/incentives/:typeId') clearIncentive(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('typeId', ParseUUIDPipe) typeId: string,
  ) {
    return this.levels.setIncentive(actor, id, typeId, null);
  }
}
