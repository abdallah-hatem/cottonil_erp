import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * The generated columns the database fills (migrations 202612170001_search_fold and
 * 202612240002_directory_filters): searched and ordered on, never read into rows, so a query without
 * an explicit `select` never returns them.
 */
export const SEARCH_OMIT = {
  employee: {
    searchText: true,
    searchCompact: true,
    foldName: true,
    foldJobTitle: true,
    codeNumber: true,
  },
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
