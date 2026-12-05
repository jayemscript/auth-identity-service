import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { UserSessionGuard } from '../../auth/guards/user-session.guard';

@Injectable()
export class OptionalUserSessionGuard implements CanActivate {
  constructor(private readonly sessions: UserSessionGuard) {}

  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.header('authorization')) return true;
    return this.sessions.canActivate(context);
  }
}
