import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ApiKeyGuard } from '../auth/guards/api-key.guard';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';

describe('RateLimitGuard', () => {
  const originalRateLimiter = process.env.RATE_LIMITER;
  const service = { consume: jest.fn() } as unknown as RateLimitService;
  const reflector = { get: jest.fn() } as unknown as Reflector;
  let guard: RateLimitGuard;

  function createContext(options: {
    path?: string;
    headers?: Record<string, string>;
    rawHeaders?: string[];
    controllerGuards?: unknown[];
  } = {}) {
    const handler = () => undefined;
    class Controller {}
    const request = {
      method: 'GET',
      path: options.path ?? '/health',
      baseUrl: '',
      route: { path: options.path ?? '/health' },
      ip: '192.0.2.10',
      socket: { remoteAddress: '192.0.2.10' },
      headers: options.headers ?? {},
      rawHeaders: options.rawHeaders ?? [],
    } as unknown as Request;
    const response = { setHeader: jest.fn() } as unknown as Response;
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
      getHandler: () => handler,
      getClass: () => Controller,
    } as unknown as ExecutionContext;
    reflector.get = jest.fn((_key: string, target: object) =>
      target === handler ? [] : options.controllerGuards ?? [],
    );
    return { context, request, response };
  }

  beforeEach(() => {
    process.env.RATE_LIMITER = 'false';
    service.consume = jest.fn().mockResolvedValue({
      allowed: true,
      retryAfterSeconds: 60,
    });
    guard = new RateLimitGuard(service, reflector);
  });

  afterAll(() => {
    if (originalRateLimiter === undefined) delete process.env.RATE_LIMITER;
    else process.env.RATE_LIMITER = originalRateLimiter;
  });

  it('applies the service and route defaults to an unguarded route', async () => {
    const { context } = createContext();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(service.consume).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('service:ip:'),
      600,
    );
    expect(service.consume).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('ip:'),
      100,
    );
  });

  it('sets Retry-After when the service IP ceiling is reached', async () => {
    service.consume = jest.fn().mockResolvedValue({
      allowed: false,
      retryAfterSeconds: 23,
    });
    const { context, response } = createContext();

    const error = await guard.canActivate(context).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '23');
    expect(service.consume).toHaveBeenCalledTimes(1);
  });

  it('rejects any override header when RATE_LIMITER is false', async () => {
    const { context } = createContext({
      headers: { 'rate-limit': '100' },
      rawHeaders: ['rate-limit', '100'],
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(service.consume).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed and repeated override headers', async () => {
    process.env.RATE_LIMITER = 'true';
    const malformed = createContext({
      headers: { 'rate-limit': '301' },
      rawHeaders: ['rate-limit', '301'],
    });
    const repeated = createContext({
      headers: { 'rate-limit': '100, 100' },
      rawHeaders: ['rate-limit', '100', 'rate-limit', '100'],
    });

    await expect(guard.canActivate(malformed.context)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(guard.canActivate(repeated.context)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects a valid override on routes without an app credential guard', async () => {
    process.env.RATE_LIMITER = 'true';
    const { context } = createContext({
      headers: { 'rate-limit': '150' },
      rawHeaders: ['rate-limit', '150'],
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('records a valid override for the app credential guard', async () => {
    process.env.RATE_LIMITER = 'true';
    const { context, request } = createContext({
      path: '/v1/auth/login',
      headers: { 'rate-limit': '150' },
      rawHeaders: ['rate-limit', '150'],
      controllerGuards: [ApiKeyGuard],
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request['rateLimitOverride']).toBe(150);
    expect(service.consume).toHaveBeenCalledTimes(1);
  });

  it('does not charge Swagger paths', async () => {
    const { context } = createContext({ path: '/docs/swagger-ui-init.js' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(service.consume).not.toHaveBeenCalled();
  });
});
