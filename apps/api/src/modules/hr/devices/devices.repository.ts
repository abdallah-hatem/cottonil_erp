import { HttpException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { audit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';
import { iso } from '../month-lock/records.pure';
import type { ParsedPunch } from './attlog.pure';

const select = {
  id: true,
  serialNumber: true,
  name: true,
  isActive: true,
  lastSeenAt: true,
  fetchFrom: true,
  fetchTo: true,
  fetchSentAt: true,
  fetchDoneAt: true,
  fetchResult: true,
} as const;

/** HR's latest request for the punches of past days. */
export interface DeviceFetch {
  from: string;
  to: string;
  /** Waiting for the machine to connect; taken by it; answered; or refused by it. */
  state: 'WAITING' | 'SENT' | 'DONE' | 'REFUSED';
  /** The punches of those days that arrived from the machine since it took the request. */
  added: number;
}

export interface DeviceRow {
  id: string;
  serialNumber: string;
  name: string;
  isActive: boolean;
  lastSeenAt: string | null;
  fetch: DeviceFetch | null;
}

type Row = Prisma.AttendanceDeviceGetPayload<{ select: typeof select }>;
const DAY = 86_400_000;

const toDevice = (row: Row, added = 0): DeviceRow => ({
  id: row.id,
  serialNumber: row.serialNumber,
  name: row.name,
  isActive: row.isActive,
  lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
  fetch:
    row.fetchFrom && row.fetchTo
      ? {
          from: iso(row.fetchFrom),
          to: iso(row.fetchTo),
          state: !row.fetchSentAt
            ? 'WAITING'
            : !row.fetchDoneAt
              ? 'SENT'
              : (row.fetchResult ?? 0) < 0
                ? 'REFUSED'
                : 'DONE',
          added,
        }
      : null,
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
    return Promise.all(rows.map(async (row) => toDevice(row, await this.arrived(tenantId, row))));
  }

  /** How many punches of the requested days came from the machine since it took the request. */
  private async arrived(tenantId: string, row: Row): Promise<number> {
    if (!row.fetchSentAt || !row.fetchFrom || !row.fetchTo) return 0;
    return this.db.punch.count({
      where: {
        tenantId,
        source: row.serialNumber,
        at: { gte: row.fetchFrom, lt: new Date(row.fetchTo.getTime() + DAY) },
        receivedAt: { gte: row.fetchSentAt },
      },
    });
  }

  /**
   * Asks for the punches of these days again, in place of any earlier request. 404 for an unknown
   * machine; 409 `DEVICE_BLOCKED` for one that may not connect.
   */
  async requestFetch(actor: TenantActor, id: string, from: string, to: string) {
    const { tenantId } = actor;
    return this.db.$transaction(async (tx) => {
      const machine = await tx.attendanceDevice.findUnique({
        where: { id, tenantId },
        select: { isActive: true },
      });
      if (!machine) throw new HttpException('NOT_FOUND', 404);
      if (!machine.isActive) throw new HttpException('DEVICE_BLOCKED', 409);
      const row = await tx.attendanceDevice.update({
        where: { id, tenantId },
        data: {
          fetchNo: { increment: 1 },
          fetchFrom: new Date(from),
          fetchTo: new Date(to),
          fetchSentAt: null,
          fetchDoneAt: null,
          fetchResult: null,
        },
        select,
      });
      await audit(tx, actor, 'hr.device.fetch_requested', id);
      return toDevice(row);
    });
  }

  /** The machine's waiting request, handed out once; null when there is none. */
  async takeFetch(tenantId: string, serialNumber: string) {
    const [taken] = await this.db.attendanceDevice.updateManyAndReturn({
      where: { serialNumber, tenantId, fetchFrom: { not: null }, fetchSentAt: null },
      data: { fetchSentAt: new Date() },
      select: { fetchNo: true, fetchFrom: true, fetchTo: true },
    });
    return taken
      ? { no: taken.fetchNo, from: iso(taken.fetchFrom!), to: iso(taken.fetchTo!) }
      : null;
  }

  /** The machine's answer to request `no`; one to a request since replaced is ignored. */
  async finishFetch(tenantId: string, serialNumber: string, no: number, result: number) {
    await this.db.attendanceDevice.updateMany({
      where: {
        serialNumber,
        tenantId,
        fetchNo: no,
        fetchSentAt: { not: null },
        fetchDoneAt: null,
      },
      data: { fetchDoneAt: new Date(), fetchResult: result },
    });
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
      return toDevice(row, await this.arrived(tenantId, row));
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
