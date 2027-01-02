import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { maxFileBytes, type Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { DocumentSettingsDto, ExpiryDto, FileDto } from './document.dto';
import { DocumentsService } from './documents.service';

/** The papers HR keeps for an employee. */
@RequirePermission('hr')
@Controller('hr/employees/:id/documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get() list(@Actor() actor: Session, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.list(actor.tenantId, id);
  }

  /** Keeps a file as the current one of its kind; the one before it stays as an earlier version. */
  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: maxFileBytes + 1, files: 1, fields: 1, fieldSize: 64, parts: 3 },
    }),
  )
  add(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { kind }: FileDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.documents.add(actor, id, kind, file?.buffer);
  }

  @Put('expiry') expiry(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { kind, expiryDate }: ExpiryDto,
  ) {
    return this.documents.setExpiry(actor, id, kind, expiryDate);
  }

  /** The file itself. */
  @Get(':fileId') async open(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const { type, content } = await this.documents.open(actor.tenantId, id, fileId);
    return new StreamableFile(content, { type, disposition: 'attachment' });
  }
}

@RequirePermission('hr')
@Controller('hr/document-settings')
export class DocumentSettingsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get() get(@Actor() actor: Session) {
    return this.documents.settings(actor.tenantId);
  }
  @Put() save(@Actor() actor: Session, @Body() input: DocumentSettingsDto) {
    return this.documents.saveSettings(actor, input);
  }
}
