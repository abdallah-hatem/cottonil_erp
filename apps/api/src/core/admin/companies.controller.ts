import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { ResponseUtil } from '../../common/utils/response.util';
import { Actor, RequirePermission } from '../auth';
import { CreateCompanyDto, PageQuery, UpdateCompanyDto } from './admin.dto';
import { CompaniesService } from './companies.service';

/** `/admin/companies` (§5). No DELETE: a company's records are kept. */
@RequirePermission('admin')
@Controller('admin/companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get() async list(@Query() query: PageQuery) {
    return ResponseUtil.paginated(await this.companies.list(query));
  }

  @Post() create(@Actor() actor: Session, @Body() input: CreateCompanyDto) {
    return this.companies.create(actor, input);
  }

  @Patch(':id') update(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdateCompanyDto,
  ) {
    return this.companies.update(actor, id, input);
  }
}
