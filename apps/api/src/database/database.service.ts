import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * The generated search columns the database fills (migration 202612170001_search_fold): searched
 * on, never read into rows, so a query without an explicit `select` never returns them.
 */
export const SEARCH_OMIT = {
  employee: { searchText: true, searchCompact: true },
} as const;

@Injectable()
export class DatabaseService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ omit: SEARCH_OMIT });
  }
  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
