import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { createHash, timingSafeEqual } from 'node:crypto';
import { verifyApiKey } from '../../../common/security';
import { APP_CREDENTIAL_ONLY } from '../../../common/security/app-credential-only.decorator';
import {
  DEFAULT_ROUTE_LIMIT,
  LOGIN_ROUTE_LIMIT,
} from '../../rate-limiter/rate-limit.constants';
import { routeLimitKey } from '../../rate-limiter/rate-limit-key';
import { RateLimitService } from '../../rate-limiter/rate-limit.service';

type AppRequest = Request & {
  applicationCredential?: { id: string; appId: string };
};

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rateLimitService: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AppRequest>();
    const supplied = request.header('x-api-key') ?? '';
    const slug = request.header('x-app-id');
    if (!slug)
      throw new UnauthorizedException(
        'Choose an app by including its slug in the X-App-Id header.',
      );

    if (verifyApiKey(process.env.API_KEY ?? '', supplied)) {
      const credentialOnly =
        Reflect.getMetadata(APP_CREDENTIAL_ONLY, context.getHandler()) === true ||
        Reflect.getMetadata(APP_CREDENTIAL_ONLY, context.getClass()) === true;
      if (credentialOnly)
        throw new ForbiddenException(
          'This operation requires a registered app credential.',
        );
      throw new UnauthorizedException(
        'The service API key is reserved for health checks. Use this app’s registered credential.',
      );
    }

    const [credentialId, secret, extra] = supplied.split('.');
    if (!credentialId || !secret || extra) {
      throw new UnauthorizedException(
        'The API key is missing or invalid. Check the X-API-Key header and try again.',
      );
    }

    const [credential] = await this.dataSource.query(
      `SELECT c.secret_hash, c.revoked_at, a.id AS app_id
       FROM apps.application_credentials c
       JOIN apps.applications a ON a.id = c.application_id
       WHERE c.id = $1 AND a.slug = $2 AND a.status = 'active'
       LIMIT 1`,
      [credentialId, slug.toLowerCase()],
    );
    const actualHash = createHash('sha256').update(secret).digest();
    const expectedHash = credential?.secret_hash
      ? Buffer.from(credential.secret_hash, 'hex')
      : Buffer.alloc(actualHash.length);
    const secretMatches =
      actualHash.length === expectedHash.length &&
      timingSafeEqual(actualHash, expectedHash);
    if (
      !credential ||
      !secretMatches ||
      credential.revoked_at
    )
      throw new UnauthorizedException(
        'The API credential is invalid, revoked, or is not issued for this app.',
      );

    request['applicationCredential'] = { id: credentialId, appId: credential.app_id };
    const devicePasswordLogin = request.method === 'POST' && request.path === '/v1/auth/device-verification';
    await this.enforceRouteLimit(
      request,
      context.switchToHttp().getResponse<Response>(),
      credential.app_id,
      request.method === 'POST' && (request.path === '/v1/auth/login' || devicePasswordLogin)
        ? LOGIN_ROUTE_LIMIT
        : DEFAULT_ROUTE_LIMIT,
      devicePasswordLogin ? 'POST:/v1/auth/login' : undefined,
    );
    return true;
  }

  private async enforceRouteLimit(
    request: Request,
    response: Response,
    appId: string,
    limit: number,
    routeOverride?: string,
  ): Promise<void> {
    const result = await this.rateLimitService.consume(
      routeLimitKey(request, appId, routeOverride),
      limit,
    );
    if (result.allowed) return;

    response.setHeader('Retry-After', String(result.retryAfterSeconds));
    throw new HttpException(
      'Too many requests. Please wait before trying again.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
