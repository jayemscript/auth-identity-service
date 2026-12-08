import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { Request } from 'express';
import { verifyAccessToken } from '../../../common/security/verify-access-token';

@Injectable()
export class UserSessionGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<
      Request & {
        identity?: { userId: string; sessionId: string; appId: string };
      }
    >();
    const token = request.header('authorization')?.replace(/^Bearer\s+/i, '');
    const appSlug = request.header('x-app-id');
    if (!token || !appSlug)
      throw new UnauthorizedException(
        'Sign in to this app and include your access token to continue.',
      );
    let claims: { sub: string; sid: string; aud: string; typ: string };
    try {
      claims = (await verifyAccessToken(
        token,
        this.jwt,
        this.dataSource,
      )) as typeof claims;
    } catch {
      throw new UnauthorizedException(
        'Your access token is invalid or expired. Please sign in again.',
      );
    }
    if (claims.typ !== 'access')
      throw new UnauthorizedException(
        'Use an access token to continue. Refresh tokens cannot access this route.',
      );
    if (claims.aud !== appSlug)
      throw new ForbiddenException({
        code: 'TOKEN_APP_MISMATCH',
        message: `This access token was issued for a different app. Use an access token issued for "${appSlug}".`,
      });

    let session: { user_id: string; slug: string; application_id: string } | undefined;
    try {
      [session] = await this.dataSource.query(
        `SELECT s.user_id AS user_id, s.application_id, a.slug
         FROM auth.sessions s
         JOIN identity.users u ON u.id = s.user_id AND u.deleted_at IS NULL
         JOIN apps.applications a ON a.id = s.application_id
         JOIN identity.user_configs c ON c.user_id = s.user_id
         WHERE s.id = $1 AND s.user_id = $2 AND s.deleted_at IS NULL
         AND s.revoked_at IS NULL AND s.expires_at > now()
         AND s.hard_expires_at > now() AND a.status = 'active'
         AND u.application_id = a.id
         AND ((u.login_method = 'email' AND u.email_verified_at IS NOT NULL)
           OR (u.login_method = 'phone' AND u.login_phone_verified_at IS NOT NULL))
         AND c.status = 'active' AND (NOT c.is_banned OR c.ban_expires_at <= now())
         `,
        [claims.sid, claims.sub],
      );
    } catch {
      throw new ServiceUnavailableException(
        'We could not verify your sign-in right now. Please try again shortly.',
      );
    }
    if (!session || session.slug !== appSlug)
      throw new UnauthorizedException(
        'Your session has ended or is no longer active. Please sign in again.',
      );

    request.identity = {
      userId: claims.sub,
      sessionId: claims.sid,
      appId: appSlug,
    };
    return true;
  }
}
