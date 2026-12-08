import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { APP_CREDENTIAL_ONLY } from '../../../src/common/security/app-credential-only.decorator';
import { RateLimitService } from '../../../src/modules/rate-limiter/rate-limit.service';
import { ApiKeyGuard } from '../../../src/modules/auth/guards/api-key.guard';

describe('ApiKeyGuard without credential scopes', () => {
  const originalApiKey = process.env.API_KEY;
  const dataSource = { query: jest.fn() } as unknown as DataSource;
  const rateLimitService = { consume: jest.fn() } as unknown as RateLimitService;
  let guard: ApiKeyGuard;

  function contextFor(headers: Record<string, string>, credentialOnly = false, path = '/v1/auth/login') {
    const handler = () => undefined;
    if (credentialOnly) Reflect.defineMetadata(APP_CREDENTIAL_ONLY, true, handler);
    const request = {
      method: 'POST',
      path,
      baseUrl: '',
      route: { path },
      ip: '192.0.2.10',
      socket: { remoteAddress: '192.0.2.10' },
      header: (name: string) => headers[name.toLowerCase()],
    } as unknown as Request;
    const response = { setHeader: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
      getHandler: () => handler,
      getClass: () => class Controller {},
    } as unknown as ExecutionContext;
    return { context, request, response };
  }

  beforeEach(() => {
    process.env.API_KEY = 'service-key';
    dataSource.query = jest.fn();
    rateLimitService.consume = jest.fn().mockResolvedValue({ allowed: true });
    guard = new ApiKeyGuard(dataSource, rateLimitService);
  });

  afterAll(() => {
    if (originalApiKey === undefined) delete process.env.API_KEY;
    else process.env.API_KEY = originalApiKey;
  });

  it('rejects the shared service key on every v1 operation', async () => {
    const { context } = contextFor({
      'x-api-key': 'service-key',
      'x-app-id': 'merchant',
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('returns the app identity after verifying a valid key, without scopes', async () => {
    const secret = 'app-secret';
    dataSource.query = jest.fn().mockResolvedValue([
      {
        secret_hash: createHash('sha256').update(secret).digest('hex'),
        revoked_at: null,
        app_id: 'merchant-id',
      },
    ]);
    const { context, request } = contextFor({
      'x-api-key': `credential-id.${secret}`,
      'x-app-id': 'merchant',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request['applicationCredential']).toEqual({
      id: 'credential-id',
      appId: 'merchant-id',
    });
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining("a.status = 'active'"),
      ['credential-id', 'merchant'],
    );
    expect(rateLimitService.consume).toHaveBeenCalledWith(expect.any(String), 30);
  });

  it('returns 429 with Retry-After when the login route limit is reached', async () => {
    const secret = 'app-secret';
    dataSource.query = jest.fn().mockResolvedValue([{
      secret_hash: createHash('sha256').update(secret).digest('hex'),
      revoked_at: null,
      app_id: 'merchant-id',
    }]);
    rateLimitService.consume = jest.fn().mockResolvedValue({
      allowed: false,
      retryAfterSeconds: 23,
    });
    const { context, response } = contextFor({
      'x-api-key': `credential-id.${secret}`,
      'x-app-id': 'merchant',
    });

    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 429 });
    expect(rateLimitService.consume).toHaveBeenCalledWith(expect.any(String), 30);
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '23');
  });

  it('shares the password attempt bucket between password login and device verification', async () => {
    const secret = 'app-secret';
    dataSource.query = jest.fn().mockResolvedValue([{
      secret_hash: createHash('sha256').update(secret).digest('hex'),
      revoked_at: null,
      app_id: 'merchant-id',
    }]);
    const headers = { 'x-api-key': `credential-id.${secret}`, 'x-app-id': 'merchant' };
    const login = contextFor(headers, false, '/v1/auth/login');
    await guard.canActivate(login.context);
    const loginKey = (rateLimitService.consume as jest.Mock).mock.calls[0][0];

    (rateLimitService.consume as jest.Mock).mockClear();
    const device = contextFor(headers, false, '/v1/auth/device-verification');
    await guard.canActivate(device.context);

    expect(rateLimitService.consume).toHaveBeenCalledWith(loginKey, 30);
  });

  it('returns a clear forbidden error for the service key on credential-only operations', async () => {
    const { context } = contextFor(
      {
        'x-api-key': 'service-key',
        'x-app-id': 'merchant',
      },
      true,
    );

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
