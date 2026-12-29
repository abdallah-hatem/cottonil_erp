import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { CompaniesController } from './companies.controller';
import { CompaniesRepository } from './companies.repository';
import { CompaniesService } from './companies.service';
import { UsersController } from './users.controller';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';

/** The companies and their users (§5): a super admin's, across every company. */
@Module({
  imports: [DatabaseModule],
  controllers: [CompaniesController, UsersController],
  providers: [CompaniesService, CompaniesRepository, UsersService, UsersRepository],
})
export class AdminModule {}
