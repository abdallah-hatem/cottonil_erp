import { HttpException, Injectable, Logger } from '@nestjs/common';
import { cairoDay, isoDay } from '@cottonil/shared';
import { fetchCommand, parseAttlog, parseReplies } from './attlog.pure';
import type { TenantActor } from '../../../core/audit';
import { DevicesRepository } from './devices.repository';

/**
 * The ZK fingerprint machines. A registered, active machine pushes its punches over ADMS (the
 * "cloud server" setting on the machine, pointed at this server); a machine without it is read
 * from the attendance log it exports to a USB stick. Either way each punch is stored once.
 */
@Injectable()
export class DevicesService {
  private readonly logger = new Logger(DevicesService.name);
  constructor(private readonly devices: DevicesRepository) {}

  list(tenantId: string) {
    return this.devices.list(tenantId);
  }

  create(actor: TenantActor, input: { serialNumber: string; name: string }) {
    return this.devices.create(actor, input);
  }

  update(actor: TenantActor, id: string, input: { name?: string; isActive?: boolean }) {
    return this.devices.update(actor, id, input);
  }

  /** Asks a machine for the punches of past days, up to today. 400 `INVALID_INPUT` otherwise. */
  fetch(actor: TenantActor, id: string, { from, to }: { from: string; to: string }) {
    if (from > to || to > isoDay(cairoDay())) throw new HttpException('INVALID_INPUT', 400);
    return this.devices.requestFetch(actor, id, from, to);
  }

  /** What a machine is to do next: a waiting request, or `OK`. Null for an unknown machine. */
  async next(serialNumber: string | undefined): Promise<string | null> {
    const tenantId = await this.company(serialNumber);
    if (tenantId === null) return null;
    const request = await this.devices.takeFetch(tenantId, serialNumber!);
    return request ? fetchCommand(request.no, request.from, request.to) : 'OK';
  }

  /** A machine's answers to its commands. False for an unknown machine. */
  async answered(serialNumber: string | undefined, body: string): Promise<boolean> {
    const tenantId = await this.company(serialNumber);
    if (tenantId === null) return false;
    for (const { no, result } of parseReplies(body)) {
      if (result < 0) this.logger.warn(`${serialNumber}: refused request ${no} (${result})`);
      await this.devices.finishFetch(tenantId, serialNumber!, no, result);
    }
    return true;
  }

  /** An exported attendance log (`*_attlog.dat`): how many punches were read, new and skipped. */
  async import(tenantId: string, content: string) {
    const { punches, skipped } = parseAttlog(content);
    if (!punches.length) throw new HttpException('NO_PUNCHES', 400);
    const added = await this.devices.savePunches(tenantId, 'import', punches);
    return { read: punches.length, added, skipped };
  }

  /** Whether `serialNumber` is a registered, active machine (ADMS handshake and polls). */
  async known(serialNumber: string | undefined) {
    return (await this.company(serialNumber)) !== null;
  }

  /** The company of the registered, active machine `serialNumber`, else null. */
  private company(serialNumber: string | undefined) {
    return serialNumber ? this.devices.seen(serialNumber) : Promise.resolve(null);
  }

  /** A machine's pushed attendance lines: the number stored (an unknown machine stores none). */
  async push(serialNumber: string | undefined, table: string | undefined, body: string) {
    const tenantId = await this.company(serialNumber);
    if (tenantId === null) return null;
    if (table !== 'ATTLOG') return 0;
    const { punches } = parseAttlog(body);
    // The punches belong to the machine's company.
    const added = await this.devices.savePunches(tenantId, serialNumber!, punches);
    if (added) this.logger.log(`${serialNumber}: ${added} punches`);
    return punches.length;
  }
}
