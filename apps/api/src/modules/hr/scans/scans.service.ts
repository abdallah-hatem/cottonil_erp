import { maxScansPerHire, type ScanResult } from '@cottonil/shared';
import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { TenantActor } from '../../../core/audit';
import { ScansRepository } from './scans.repository';
import { recognizeImage } from './ocr';

@Injectable()
export class ScansService implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly scans: ScansRepository) {}

  // Accept the three documents of one hire together (ID front, ID back, certificate) and
  // bound memory across all operators.
  private activeScans = 0;
  private timer?: NodeJS.Timeout;

  onModuleInit() {
    // Only opaque references exist in the database. Authorization checks expiry independently.
    this.timer = setInterval(() => {
      void this.scans
        .purgeExpired()
        .catch(() => Logger.warn('Expired scan cleanup failed', 'ScansService'));
    }, 60_000).unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async create(
    actor: TenantActor,
    kind: ScanResult['kind'],
    image?: Express.Multer.File,
  ): Promise<ScanResult> {
    if (!image?.buffer?.length) throw new HttpException('INVALID_INPUT', 400);
    if (this.activeScans >= maxScansPerHire) throw new HttpException('SCAN_BUSY', 429);
    this.activeScans++;
    try {
      const fields = await recognizeImage(image.buffer, image.mimetype, kind);
      const ref = await this.scans.registerScan(actor, kind);
      return { ...ref, kind, expiresAt: ref.expiresAt.toISOString(), fields };
    } finally {
      this.activeScans--;
    }
  }

  remove(actor: TenantActor, id: string) {
    return this.scans.discardScan(actor, id);
  }
}
