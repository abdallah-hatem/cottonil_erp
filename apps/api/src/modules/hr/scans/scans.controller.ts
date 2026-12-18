import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsIn } from 'class-validator';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ScansService } from './scans.service';
import { maxBytes } from './ocr';

class ScanDto {
  @IsIn(['nationalId', 'nationalIdBack', 'birthCertificate'])
  kind!: 'nationalId' | 'nationalIdBack' | 'birthCertificate';
}

@Controller('hr/scans')
@RequirePermission('hr')
export class ScansController {
  constructor(private readonly scans: ScansService) {}

  @Post()
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: maxBytes + 1, files: 1, fields: 1, fieldSize: 64, parts: 3 },
    }),
  )
  create(
    @Actor() actor: Session,
    @Body() body: ScanDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.scans.create(actor.userId, body.kind, image);
  }

  @Delete(':scanId')
  remove(@Actor() actor: Session, @Param('scanId', ParseUUIDPipe) id: string) {
    return this.scans.remove(actor.userId, id);
  }
}
