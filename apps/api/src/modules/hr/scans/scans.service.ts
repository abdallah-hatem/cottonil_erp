import type { ScanResult } from '@cottonil/shared';
import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import { discardScan, purgeExpired, registerScan } from './scans.repository';
import { recognizeImage } from './ocr';

@Injectable()
export class ScansService implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly db: DatabaseService) {}

  private busy = false;
  private timer?: NodeJS.Timeout;

  onModuleInit() {
    // Only opaque references exist in the database. Authorization checks expiry independently.
    this.timer = setInterval(() => {
      void purgeExpired(this.db).catch(() =>
        Logger.warn('Expired scan cleanup failed', 'ScansService'),
      );
    }, 60_000).unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async create(
    userId: string,
    kind: ScanResult['kind'],
    image?: Express.Multer.File,
  ): Promise<ScanResult> {
    if (!image?.buffer?.length) throw new HttpException('INVALID_INPUT', 400);
    if (this.busy) throw new HttpException('SCAN_BUSY', 429);
    this.busy = true;
    try {
      const fields = await recognizeImage(image.buffer, image.mimetype);
      const ref = await registerScan(this.db, userId, kind);
      return { ...ref, kind, expiresAt: ref.expiresAt.toISOString(), fields };
    } finally {
      this.busy = false;
    }
  }

  remove(userId: string, id: string) {
    return discardScan(this.db, userId, id);
  }
}
