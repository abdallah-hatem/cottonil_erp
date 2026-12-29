import { HttpException, Injectable } from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { hashPassword } from '../auth';
import type { CreateUserDto, UpdateUserDto, UsersQuery } from './admin.dto';
import { UsersRepository } from './users.repository';

@Injectable()
export class UsersService {
  constructor(private readonly users: UsersRepository) {}

  list(query: UsersQuery) {
    return this.users.page(query);
  }

  async create(actor: Session, { password, ...input }: CreateUserDto) {
    return this.users.create(actor.userId, input, await hashPassword(password));
  }

  /** Nobody ends their own access, so there is always a super admin left (§5). */
  update(actor: Session, id: string, input: UpdateUserDto) {
    if (id === actor.userId && (input.superAdmin === false || input.isActive === false)) {
      throw new HttpException('OWN_ACCOUNT', 409);
    }
    return this.users.update(actor.userId, id, input);
  }

  /** Someone else's: their own is changed with the current one (`auth/password`). */
  async resetPassword(actor: Session, id: string, password: string) {
    if (id === actor.userId) throw new HttpException('OWN_ACCOUNT', 409);
    return this.users.resetPassword(actor.userId, id, await hashPassword(password));
  }
}
