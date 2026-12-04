import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ApiKeyGuard } from '../auth/guards/api-key.guard';
import {
  DEFAULT_ROUTE_LIMIT,
  MAX_RATE_LIMIT_OVERRIDE,
  RATE_LIMIT_WINDOW_MS,
  SERVICE_IP_LIMIT,
} from './rate-limit.constants';
import { routeLimitKey, serviceIpLimitKey } from './rate-limit-key';
import { RateLimitService } from './rate-limit.service';

type RateLimitedRequest = Request & { rateLimitOverride?: number };

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimitService: RateLimitService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RateLimitedRequest>();
    if (request.method === 'OPTIONS' || this.isSwaggerRequest(request.path))
      return true;

    const response = context.switchToHttp().getResponse<Response>();
    await this.consume(serviceIpLimitKey(request), SERVICE_IP_LIMIT, response);

    const override = this.readOverride(request);
    if (override !== undefined && !this.hasAppCredentialGuard(context))
      throw new ForbiddenException(
        'The rate-limit header requires an app credential with the rate-limit:override scope.',
      );
    request.rateLimitOverride = override;

    if (!this.hasAppCredentialGuard(context)) {
      await this.consume(
        routeLimitKey(request),
        DEFAULT_ROUTE_LIMIT,
        response,
      );
    }
    return true;
  }

  private readOverride(request: Request): number | undefined {
    const rawHeader = request.headers['rate-limit'];
    if (rawHeader === undefined) return undefined;

    const occurrences = request.rawHeaders.reduce(
      (count, header, index) =>
        index % 2 === 0 && header.toLowerCase() === 'rate-limit'
          ? count + 1
          : count,
      0,
    );
    if (occurrences > 1)
      throw new BadRequestException('Send the rate-limit header only once.');

    if (process.env.RATE_LIMITER?.trim().toLowerCase() !== 'true')
      throw new BadRequestException(
        'Rate-limit header overrides are disabled for this service.',
      );

    if (
      Array.isArray(rawHeader) ||
      !/^(?:[1-9]\d?|[12]\d{2}|300)$/.test(rawHeader.trim())
    )
      throw new BadRequestException(
        `The rate-limit header must be an integer from 1 to ${MAX_RATE_LIMIT_OVERRIDE}.`,
      );

    return Number(rawHeader.trim());
  }

  private hasAppCredentialGuard(context: ExecutionContext): boolean {
    const handlerGuards =
      this.reflector.get<unknown[]>(GUARDS_METADATA, context.getHandler()) ?? [];
    const controllerGuards =
      this.reflector.get<unknown[]>(GUARDS_METADATA, context.getClass()) ?? [];
    return [...handlerGuards, ...controllerGuards].includes(ApiKeyGuard);
  }

  private async consume(
    key: string,
    limit: number,
    response: Response,
  ): Promise<void> {
    const result = await this.rateLimitService.consume(key, limit);
    if (result.allowed) return;

    response.setHeader('Retry-After', String(result.retryAfterSeconds));
    throw new HttpException(
      'Too many requests. Please wait before trying again.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private isSwaggerRequest(path: string): boolean {
    return /^\/docs(?:\/|-|$)/.test(path);
  }
}
