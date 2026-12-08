import { BadRequestException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ApiKeyGuard } from '../../../src/modules/auth/guards/api-key.guard';
import { RateLimitGuard } from '../../../src/modules/rate-limiter/rate-limit.guard';
import { RateLimitService } from '../../../src/modules/rate-limiter/rate-limit.service';

describe('RateLimitGuard defaults', () => {
  const service = { consume: jest.fn() } as unknown as RateLimitService;
  const reflector = { get: jest.fn() } as unknown as Reflector;
  let guard: RateLimitGuard;

  function contextFor(headers: Record<string, string> = {}, appGuard = false) {
    const handler = () => undefined;
    class Controller {}
    const request = {
      method: 'POST',
      path: '/v1/auth/login',
      baseUrl: '',
      route: { path: '/v1/auth/login' },
      ip: '192.0.2.10',
      socket: { remoteAddress: '192.0.2.10' },
      headers,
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
      target === handler ? [] : appGuard ? [ApiKeyGuard] : [],
    );
    return { context, response };
  }

  beforeEach(() => {
    service.consume = jest.fn().mockResolvedValue({
      allowed: true,
      retryAfterSeconds: 60,
    });
    guard = new RateLimitGuard(service, reflector);
  });

  it('applies fixed service and route limits and avoids double-counting app routes', async () => {
    const { context } = contextFor({}, true);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(service.consume).toHaveBeenCalledTimes(1);
    expect(service.consume).toHaveBeenCalledWith(
      expect.stringContaining('service:ip:'),
      600,
    );
  });

  it('rejects the removed rate-limit request header', async () => {
    const { context } = contextFor({ 'rate-limit': '150' });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(service.consume).toHaveBeenCalledTimes(1);
  });
});
