import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { IsBoolean, IsDateString, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import type { Request, Response } from 'express';
import type { Session } from '@cottonil/shared';
import { Actor, Public, RequirePermission } from '../../../core/auth';
import { trim } from '../employees/employee.dto';
import { admsOptions } from './attlog.pure';
import { DevicesService } from './devices.service';

const present = ValidateIf((_, v) => v !== undefined);

class DeviceDto {
  @trim() @Matches(/^[A-Za-z0-9-]{4,40}$/) serialNumber: string;
  @trim() @IsString() @Matches(/\S/) @MaxLength(100) name: string;
}
class DeviceUpdateDto {
  @present @trim() @IsString() @Matches(/\S/) @MaxLength(100) name?: string;
  @present @IsBoolean() isActive?: boolean;
}
/** The days to ask a machine for, both included. */
class FetchDto {
  @Matches(/^\d{4}-\d\d-\d\d$/) @IsDateString({ strict: true }) from: string;
  @Matches(/^\d{4}-\d\d-\d\d$/) @IsDateString({ strict: true }) to: string;
}
/** The exported log's text, read by the browser (up to the body limit). */
class ImportDto {
  @IsString() @MaxLength(5_000_000) content: string;
}

/** `/hr/attendance-devices`: register machines and import their exported attendance logs. */
@RequirePermission('hr')
@Controller('hr/attendance-devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get() list(@Actor() actor: Session) {
    return this.devices.list(actor.tenantId);
  }

  @Post() create(@Actor() actor: Session, @Body() input: DeviceDto) {
    return this.devices.create(actor, input);
  }

  @Patch(':id') update(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: DeviceUpdateDto,
  ) {
    return this.devices.update(actor, id, input);
  }

  /** Asks the machine to send the punches of past days again, when it next connects. */
  @Post(':id/fetch') @HttpCode(200) fetch(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: FetchDto,
  ) {
    return this.devices.fetch(actor, id, input);
  }

  @Post('import') @HttpCode(200) import(@Actor() actor: Session, @Body() input: ImportDto) {
    return this.devices.import(actor.tenantId, input.content);
  }
}

/**
 * ZK ADMS ("push" / cloud server) on `/iclock`, outside `/api/v1`: the paths and plain-text answers
 * the machines' firmware expects. Served only on the machines' own port (`machineServer`), and only
 * to machines HR registered (by serial number). The protocol carries no password: that port must be
 * blocked from the internet.
 */
@Public()
@Controller('iclock')
export class AdmsController {
  constructor(private readonly devices: DevicesService) {}

  private static text(res: Response, status: number, body: string) {
    res.status(status).type('text/plain').send(body);
  }

  /** Handshake: the machine asks what to send. */
  @Get('cdata') async options(@Query('SN') sn: string | undefined, @Res() res: Response) {
    if (!(await this.devices.known(sn))) return AdmsController.text(res, 404, 'UNKNOWN DEVICE');
    AdmsController.text(res, 200, admsOptions(sn!));
  }

  /** The machine's records; attendance (`table=ATTLOG`) is stored, the rest acknowledged. */
  @Post('cdata') async data(
    @Query('SN') sn: string | undefined,
    @Query('table') table: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const body = typeof req.body === 'string' ? req.body : '';
    const count = await this.devices.push(sn, table, body);
    if (count === null) return AdmsController.text(res, 404, 'UNKNOWN DEVICE');
    AdmsController.text(res, 200, `OK: ${count}`);
  }

  /** The machine polls for commands: the punches of past days HR asked for, or none. */
  @Get('getrequest') async poll(@Query('SN') sn: string | undefined, @Res() res: Response) {
    const next = await this.devices.next(sn);
    if (next === null) return AdmsController.text(res, 404, 'UNKNOWN DEVICE');
    AdmsController.text(res, 200, next);
  }

  /** The machine's answer to a command it took. */
  @Post('devicecmd') async command(
    @Query('SN') sn: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const body = typeof req.body === 'string' ? req.body : '';
    if (!(await this.devices.answered(sn, body)))
      return AdmsController.text(res, 404, 'UNKNOWN DEVICE');
    AdmsController.text(res, 200, 'OK');
  }
}
