import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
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
  SERVICE_IP_LIMIT,
} from './rate-limit.constants';
import { routeLimitKey, serviceIpLimitKey } from './rate-limit-key';
import { RateLimitService } from './rate-limit.service';

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimitService: RateLimitService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    if (request.method === 'OPTIONS' || this.isSwaggerRequest(request.path))
      return true;

    const response = context.switchToHttp().getResponse<Response>();
    await this.consume(serviceIpLimitKey(request), SERVICE_IP_LIMIT, response);

    if (request.headers['rate-limit'] !== undefined)
      throw new BadRequestException('The rate-limit header is not supported.');

    if (!this.hasAppCredentialGuard(context)) {
      await this.consume(
        routeLimitKey(request),
        DEFAULT_ROUTE_LIMIT,
        response,
      );
    }
    return true;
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

  private hasAppCredentialGuard(context: ExecutionContext): boolean {
    const handlerGuards =
      this.reflector.get<unknown[]>(GUARDS_METADATA, context.getHandler()) ?? [];
    const controllerGuards =
      this.reflector.get<unknown[]>(GUARDS_METADATA, context.getClass()) ?? [];
    return [...handlerGuards, ...controllerGuards].includes(ApiKeyGuard);
  }
}
