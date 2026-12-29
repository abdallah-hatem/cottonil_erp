import { Injectable } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import type { CreateCompanyDto, PageQuery, UpdateCompanyDto } from './admin.dto';
import { CompaniesRepository } from './companies.repository';

@Injectable()
export class CompaniesService {
  constructor(private readonly companies: CompaniesRepository) {}

  list(query: PageQuery) {
    return this.companies.page(query);
  }
  create(actor: Session, input: CreateCompanyDto) {
    return this.companies.create(actor.userId, input);
  }
  update(actor: Session, id: string, input: UpdateCompanyDto) {
    return this.companies.update(actor.userId, id, input);
  }
}
