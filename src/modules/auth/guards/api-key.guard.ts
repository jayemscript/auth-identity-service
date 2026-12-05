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
import { Reflector } from '@nestjs/core';
import { verifyApiKey } from '../../../common/security';
import {
  APP_CREDENTIAL_ONLY,
  APP_ANY_SCOPES,
  APP_SCOPE_PARAM,
  APP_SCOPES,
  hasAnyRequiredScope,
  hasRequiredScopes,
  resolvePurposeScope,
} from '../../../common/security/app-scopes';
import {
  DEFAULT_ROUTE_LIMIT,
  RATE_LIMIT_OVERRIDE_SCOPE,
} from '../../rate-limiter/rate-limit.constants';
import { routeLimitKey } from '../../rate-limiter/rate-limit-key';
import { RateLimitService } from '../../rate-limiter/rate-limit.service';

type RateLimitedRequest = Request & { rateLimitOverride?: number };

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly dataSource: DataSource,
    private readonly reflector: Reflector,
    private readonly rateLimitService: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RateLimitedRequest>();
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
          'This operation requires a purpose-scoped app credential.',
        );
      if (request.rateLimitOverride !== undefined)
        throw new ForbiddenException(
          'The service API key cannot override an app rate limit. Use an app credential with the rate-limit:override scope.',
        );

      const [application] = await this.dataSource.query(
        `SELECT id FROM apps.applications
         WHERE slug = $1 AND status = 'active'`,
        [slug.toLowerCase()],
      );
      if (!application)
        throw new UnauthorizedException(
          'The X-App-Id header must identify an active registered app.',
        );

      request['applicationCredential'] = {
        id: 'service-api-key',
        appId: application.id,
        scopes: [],
        serviceKey: true,
      };
      await this.enforceRouteLimit(
        request,
        context.switchToHttp().getResponse<Response>(),
        application.id,
        DEFAULT_ROUTE_LIMIT,
      );
      return true;
    }

    const [credentialId, secret, extra] = supplied.split('.');
    if (!credentialId || !secret || extra) {
      throw new UnauthorizedException(
        'The API key is missing or invalid. Check the X-API-Key header and try again.',
      );
    }

    const [credential] = await this.dataSource.query(
      `SELECT c.secret_hash, c.expires_at, c.revoked_at, a.id AS app_id,
         COALESCE(array_agg(s.scope) FILTER (WHERE s.scope IS NOT NULL), '{}') AS scopes
       FROM apps.application_credentials c
       JOIN apps.applications a ON a.id = c.application_id
       LEFT JOIN apps.application_credential_scopes s ON s.credential_id = c.id
       WHERE c.id = $1 AND a.slug = $2 AND a.status = 'active'
       GROUP BY c.secret_hash, c.expires_at, c.revoked_at, a.id`,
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
      credential.revoked_at ||
      (credential.expires_at && new Date(credential.expires_at) <= new Date())
    )
      throw new UnauthorizedException(
        'The API credential is invalid, expired, revoked, or is not issued for this app.',
      );

    const configuredRequiredScopes = this.reflector.getAllAndOverride<string[]>(
      APP_SCOPES,
      [context.getHandler(), context.getClass()],
    );
    const anyRequiredScopes = this.reflector.getAllAndOverride<string[]>(
      APP_ANY_SCOPES,
      [context.getHandler(), context.getClass()],
    ) ?? [];
    const scopeParam = this.reflector.getAllAndOverride<'purpose'>(
      APP_SCOPE_PARAM,
      [context.getHandler(), context.getClass()],
    );
    const purposeParam = scopeParam
      ? request.params?.[scopeParam]
      : undefined;
    const purposeScope = typeof purposeParam === 'string'
      ? resolvePurposeScope(purposeParam)
      : undefined;
    if (scopeParam && !purposeScope)
      throw new ForbiddenException(
        'This API credential does not have permission to use this operation.',
      );
    const requiredScopes = configuredRequiredScopes ??
      (scopeParam ? (purposeScope ? [purposeScope] : []) : undefined) ??
      (anyRequiredScopes.length > 0 ? [] : ['auth:use']);
    const scopes = credential.scopes as string[];
    const override = request.rateLimitOverride;
    if (
      !hasRequiredScopes(scopes, requiredScopes) ||
      (anyRequiredScopes.length > 0 &&
        !hasAnyRequiredScope(scopes, anyRequiredScopes))
    )
      throw new ForbiddenException(
        'This API credential does not have permission to use this operation.',
      );
    if (override !== undefined && !scopes.includes(RATE_LIMIT_OVERRIDE_SCOPE))
      throw new ForbiddenException(
        'This API credential needs the rate-limit:override scope to set a custom limit.',
      );
    request['applicationCredential'] = { id: credentialId, appId: credential.app_id, scopes };
    await this.enforceRouteLimit(
      request,
      context.switchToHttp().getResponse<Response>(),
      credential.app_id,
      override ?? DEFAULT_ROUTE_LIMIT,
    );
    return true;
  }

  private async enforceRouteLimit(
    request: Request,
    response: Response,
    appId: string,
    limit: number,
  ): Promise<void> {
    const result = await this.rateLimitService.consume(
      routeLimitKey(request, appId),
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
