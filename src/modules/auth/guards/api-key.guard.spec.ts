import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { APP_CREDENTIAL_ONLY } from '../../../common/security/app-credential-only.decorator';
import { RateLimitService } from '../../rate-limiter/rate-limit.service';
import { ApiKeyGuard } from './api-key.guard';

describe('ApiKeyGuard', () => {
  const originalApiKey = process.env.API_KEY;
  const dataSource = { query: jest.fn() } as unknown as DataSource;
  const rateLimitService = {
    consume: jest.fn(),
  } as unknown as RateLimitService;
  let guard: ApiKeyGuard;

  function createContext(headers: Record<string, string>, credentialOnly = false) {
    const handler = () => undefined;
    if (credentialOnly) Reflect.defineMetadata(APP_CREDENTIAL_ONLY, true, handler);
    const request = {
      method: 'POST',
      path: '/v1/auth/login',
      baseUrl: '',
      route: { path: '/v1/auth/login' },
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
    process.env.API_KEY = 'service-test-key';
    dataSource.query = jest.fn();
    rateLimitService.consume = jest.fn().mockResolvedValue({
      allowed: true,
      retryAfterSeconds: 60,
    });
    guard = new ApiKeyGuard(dataSource, rateLimitService);
  });

  afterAll(() => {
    if (originalApiKey === undefined) delete process.env.API_KEY;
    else process.env.API_KEY = originalApiKey;
  });

  it('rejects the deployment key on v1 endpoints', async () => {
    const { context } = createContext({
      'x-api-key': 'service-test-key',
      'x-app-id': 'public-app',
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('reports credential-only operations when the deployment key is used', async () => {
    const { context } = createContext(
      {
        'x-api-key': 'service-test-key',
        'x-app-id': 'public-app',
      },
      true,
    );

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('accepts an active app credential without scope checks', async () => {
    const secret = 'app-credential-secret';
    dataSource.query = jest.fn().mockResolvedValue([
      {
        secret_hash: createHash('sha256').update(secret).digest('hex'),
        revoked_at: null,
        app_id: 'app-id',
      },
    ]);
    const { context, request } = createContext({
      'x-api-key': `credential-id.${secret}`,
      'x-app-id': 'public-app',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining("a.status = 'active'"),
      ['credential-id', 'public-app'],
    );
    expect(request['applicationCredential']).toEqual({
      id: 'credential-id',
      appId: 'app-id',
    });
    expect(rateLimitService.consume).toHaveBeenCalledWith(
      expect.stringContaining('app:app-id:'),
      100,
    );
  });

  it('rejects a revoked app credential', async () => {
    const secret = 'app-credential-secret';
    dataSource.query = jest.fn().mockResolvedValue([
      {
        secret_hash: createHash('sha256').update(secret).digest('hex'),
        revoked_at: new Date(),
        app_id: 'app-id',
      },
    ]);
    const { context } = createContext({
      'x-api-key': `credential-id.${secret}`,
      'x-app-id': 'public-app',
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects a credential with a mismatched secret', async () => {
    dataSource.query = jest.fn().mockResolvedValue([
      {
        secret_hash: '0'.repeat(64),
        revoked_at: null,
        app_id: 'app-id',
      },
    ]);
    const { context } = createContext({
      'x-api-key': 'credential-id.app-credential-secret',
      'x-app-id': 'public-app',
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('requires an app slug before checking credentials', async () => {
    const { context } = createContext({ 'x-api-key': 'credential.secret' });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(dataSource.query).not.toHaveBeenCalled();
  });
});
