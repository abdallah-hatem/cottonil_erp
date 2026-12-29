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
} from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { ResponseUtil } from '../../common/utils/response.util';
import { Actor, RequirePermission } from '../auth';
import { CreateUserDto, ResetPasswordDto, UpdateUserDto, UsersQuery } from './admin.dto';
import { UsersService } from './users.service';

/** `/admin/users` (§5): the users of every company. No DELETE: a user is deactivated. */
@RequirePermission('admin')
@Controller('admin/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get() async list(@Query() query: UsersQuery) {
    return ResponseUtil.paginated(await this.users.list(query));
  }

  @Post() create(@Actor() actor: Session, @Body() input: CreateUserDto) {
    return this.users.create(actor, input);
  }

  @Patch(':id') update(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdateUserDto,
  ) {
    return this.users.update(actor, id, input);
  }

  @Post(':id/password')
  @HttpCode(200)
  resetPassword(
    @Actor() actor: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { password }: ResetPasswordDto,
  ) {
    return this.users.resetPassword(actor, id, password);
  }
}
