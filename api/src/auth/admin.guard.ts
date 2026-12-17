import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { SessionIdentity } from './auth.service.js';
import { DatabaseService } from '../database.service.js';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async canActivate(context: ExecutionContext) {
    const { identity } = context.switchToHttp().getRequest<{ identity?: SessionIdentity }>();
    if (!identity) throw new UnauthorizedException();
    const user = await this.db.utilisateurs.findUnique({
      where: { id: identity.userId }, select: { permission: true },
    });
    if (!user) throw new UnauthorizedException();
    if (user.permission !== 1) throw new ForbiddenException('Droits administrateur requis');
    return true;
  }
}
