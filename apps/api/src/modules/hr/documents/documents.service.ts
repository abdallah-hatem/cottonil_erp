import { HttpException, Injectable } from '@nestjs/common';
import {
  maxFileBytes,
  type DocumentSettings,
  type ExpiringKind,
  type FileKind,
  type FileType,
} from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import { DocumentsRepository } from './documents.repository';

const signatures: [FileType, Buffer][] = [
  ['image/png', Buffer.from('89504e470d0a1a0a', 'hex')],
  ['image/jpeg', Buffer.from('ffd8ff', 'hex')],
  ['application/pdf', Buffer.from('%PDF-')],
];
/** What a file is by its first bytes, whatever the browser called it. */
export const fileType = (content: Buffer): FileType | undefined =>
  signatures.find(([, start]) => content.subarray(0, start.length).equals(start))?.[0];

@Injectable()
export class DocumentsService {
  constructor(private readonly documents: DocumentsRepository) {}

  list(tenantId: string, employeeId: string) {
    return this.documents.list(tenantId, employeeId);
  }

  add(actor: TenantActor, employeeId: string, kind: FileKind, content?: Buffer) {
    if (!content?.length) throw new HttpException('INVALID_INPUT', 400);
    if (content.length > maxFileBytes) throw new HttpException('FILE_TOO_LARGE', 413);
    const type = fileType(content);
    if (!type) throw new HttpException('UNSUPPORTED_FILE', 415);
    return this.documents.add(actor, employeeId, { kind, type, content });
  }

  setExpiry(actor: TenantActor, employeeId: string, kind: ExpiringKind, date: string | null) {
    return this.documents.setExpiry(actor, employeeId, kind, date);
  }

  open(tenantId: string, employeeId: string, id: string) {
    return this.documents.open(tenantId, employeeId, id);
  }

  settings(tenantId: string) {
    return this.documents.settings(tenantId);
  }

  saveSettings(actor: TenantActor, input: DocumentSettings) {
    return this.documents.saveSettings(actor, input);
  }
}
