import { HttpException, Injectable } from '@nestjs/common';
import {
  isMaleId,
  missingKinds,
  neededKinds,
  type DocumentSettings,
  type EmployeeDocuments,
  type ExpiringKind,
  type FileKind,
  type FileType,
} from '@cottonil/shared';
import { audit, type TenantActor } from '../../../core/audit';
import { DatabaseService } from '../../../database/database.service';

/** The settings row has no uuid of its own; a fixed one names it in the company's trail. */
const SETTINGS_RECORD = '00000000-0000-4000-8000-000000000003';
const iso = (date: Date | null) => date && date.toISOString().slice(0, 10);

@Injectable()
export class DocumentsRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(tenantId: string, employeeId: string): Promise<EmployeeDocuments> {
    const found = await this.db.employee.findUnique({
      where: { id: employeeId, tenantId },
      select: {
        nationalId: true,
        idExpiryDate: true,
        militaryExpiryDate: true,
        files: {
          // Never the content: a list is names and dates.
          select: {
            id: true,
            kind: true,
            type: true,
            size: true,
            createdAt: true,
            replacedAt: true,
            uploader: { select: { displayName: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        },
      },
    });
    if (!found) throw new HttpException('NOT_FOUND', 404);
    const male = isMaleId(found.nationalId);
    return {
      files: found.files.map(({ uploader, createdAt, replacedAt, type, ...file }) => ({
        ...file,
        type: type as FileType,
        uploadedBy: uploader.displayName,
        uploadedAt: createdAt.toISOString(),
        current: replacedAt === null,
      })),
      missing: missingKinds(
        male,
        found.files.map(({ kind }) => kind),
      ),
      needed: neededKinds(male),
      expiry: {
        idCardBack: iso(found.idExpiryDate),
        militaryCertificate: iso(found.militaryExpiryDate),
      },
    };
  }

  async add(
    actor: TenantActor,
    employeeId: string,
    file: { kind: FileKind; type: FileType; content: Buffer },
  ): Promise<EmployeeDocuments> {
    const { tenantId, userId } = actor;
    const { kind, type, content } = file;
    await this.db.$transaction(async (tx) => {
      // Two uploads of one kind take turns, so the later one is the current one.
      const lock = employeeId + kind;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`;
      const employee = await tx.employee.findUnique({
        where: { id: employeeId, tenantId },
        select: { id: true },
      });
      if (!employee) throw new HttpException('NOT_FOUND', 404);
      await tx.employeeFile.updateMany({
        where: { tenantId, employeeId, kind, replacedAt: null },
        data: { replacedAt: new Date() },
      });
      await tx.employeeFile.create({
        data: {
          tenantId,
          employeeId,
          kind,
          type,
          size: content.length,
          content: new Uint8Array(content),
          uploadedBy: userId,
        },
        select: { id: true },
      });
      await audit(tx, actor, 'hr.employee.file_added', employeeId);
    });
    return this.list(tenantId, employeeId);
  }

  async setExpiry(
    actor: TenantActor,
    employeeId: string,
    kind: ExpiringKind,
    expiryDate: string | null,
  ): Promise<EmployeeDocuments> {
    const { tenantId } = actor;
    const date = expiryDate === null ? null : new Date(expiryDate);
    await this.db.$transaction(async (tx) => {
      const where = { id: employeeId, tenantId };
      const { count } =
        kind === 'idCardBack'
          ? await tx.employee.updateMany({ where, data: { idExpiryDate: date } })
          : await tx.employee.updateMany({ where, data: { militaryExpiryDate: date } });
      if (!count) throw new HttpException('NOT_FOUND', 404);
      await audit(tx, actor, 'hr.employee.document_expiry_updated', employeeId);
    });
    return this.list(tenantId, employeeId);
  }

  async open(tenantId: string, employeeId: string, id: string) {
    const file = await this.db.employeeFile.findUnique({
      where: { id, tenantId, employeeId },
      select: { type: true, content: true },
    });
    if (!file) throw new HttpException('NOT_FOUND', 404);
    return file;
  }

  async settings(tenantId: string): Promise<DocumentSettings> {
    const row = await this.db.documentSettings.findUnique({
      where: { tenantId },
      select: { expiringDays: true },
    });
    return row ?? { expiringDays: null };
  }

  async saveSettings(actor: TenantActor, { expiringDays }: DocumentSettings) {
    const { tenantId, userId } = actor;
    await this.db.$transaction(async (tx) => {
      await tx.documentSettings.upsert({
        where: { tenantId },
        create: { tenantId, expiringDays, updatedBy: userId },
        update: { expiringDays, updatedBy: userId },
      });
      await audit(tx, actor, 'hr.document_settings.updated', SETTINGS_RECORD);
    });
    return this.settings(tenantId);
  }
}
