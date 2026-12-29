import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { audit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import type { ParsedPunch } from './attlog.pure';

const select = {
  id: true,
  serialNumber: true,
  name: true,
  isActive: true,
  lastSeenAt: true,
} as const;

export interface DeviceRow {
  id: string;
  serialNumber: string;
  name: string;
  isActive: boolean;
  lastSeenAt: string | null;
}

const toDevice = (
  row: Prisma.AttendanceDeviceGetPayload<{ select: typeof select }>,
): DeviceRow => ({
  ...row,
  lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
});

/** The ZK machines each company registered, and the punches they send. */
@Injectable()
export class DevicesRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(tenantId: string): Promise<DeviceRow[]> {
    const rows = await this.db.attendanceDevice.findMany({
      where: { tenantId },
      select,
      orderBy: { name: 'asc' },
    });
    return rows.map(toDevice);
  }

  /** 409 `DEVICE_SERIAL_TAKEN` when any company has a machine with this serial number. */
  async create(actor: TenantActor, input: { serialNumber: string; name: string }) {
    const { tenantId } = actor;
    try {
      return await this.db.$transaction(async (tx) => {
        const row = await tx.attendanceDevice.create({ data: { ...input, tenantId }, select });
        await audit(tx, actor, 'hr.device.created', row.id);
        return toDevice(row);
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new HttpException('DEVICE_SERIAL_TAKEN', 409);
      throw err;
    }
  }

  async update(actor: TenantActor, id: string, input: { name?: string; isActive?: boolean }) {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      if (!(await tx.attendanceDevice.count({ where: { id, tenantId } })))
        throw new HttpException('NOT_FOUND', 404);
      const row = await tx.attendanceDevice.update({
        where: { id, tenantId },
        data: { ...input, tenantId },
        select,
      });
      await audit(tx, actor, 'hr.device.updated', id);
      return toDevice(row);
    });
  }

  /**
   * The company of the registered, active machine with this serial number, noting that it was seen;
   * null for any other. A machine names itself by its serial number alone.
   */
  async seen(serialNumber: string): Promise<string | null> {
    const machine = await this.db.attendanceDevice.findUnique({
      where: { serialNumber },
      select: { id: true, tenantId: true, isActive: true },
    });
    if (!machine?.isActive) return null;
    const { id, tenantId } = machine;
    await this.db.attendanceDevice.update({
      where: { id, tenantId },
      data: { lastSeenAt: new Date() },
    });
    return tenantId;
  }

  /**
   * Stores a company's punches; one already stored (same user and time) is skipped. Returns how
   * many were new.
   */
  async savePunches(
    tenantId: string,
    source: string,
    punches: readonly ParsedPunch[],
  ): Promise<number> {
    if (!punches.length) return 0;
    const { count } = await this.db.punch.createMany({
      data: punches.map((p) => ({ tenantId, source, pin: p.pin, at: new Date(p.at + 'Z') })),
      skipDuplicates: true,
    });
    return count;
  }

  /** The company's punches of these users from `from` (inclusive) to `to` (exclusive), wall times. */
  async punches(tenantId: string, pins: readonly string[], from: Date, to: Date) {
    if (!pins.length) return [];
    return this.db.punch.findMany({
      where: { tenantId, pin: { in: [...pins] }, at: { gte: from, lt: to } },
      select: { pin: true, at: true },
    });
  }
}
