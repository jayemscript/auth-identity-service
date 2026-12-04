import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../../rate-limiter/rate-limit.service';
import { APP_ANY_SCOPES, APP_SCOPES } from '../../../common/security/app-scopes';
import { ApiKeyGuard } from './api-key.guard';

describe('ApiKeyGuard', () => {
  const originalApiKey = process.env.API_KEY;
  const dataSource = { query: jest.fn() } as unknown as DataSource;
  const reflector = {
    getAllAndOverride: jest.fn(),
  } as unknown as Reflector;
  const rateLimitService = {
    consume: jest.fn(),
  } as unknown as RateLimitService;
  let guard: ApiKeyGuard;

  function createContext(
    headers: Record<string, string>,
    rateLimitOverride?: number,
  ) {
    const request = {
      method: 'POST',
      path: '/v1/auth/login',
      baseUrl: '',
      route: { path: '/v1/auth/login' },
      ip: '192.0.2.10',
      socket: { remoteAddress: '192.0.2.10' },
      header: (name: string) => headers[name.toLowerCase()],
      rateLimitOverride,
    } as unknown as Request;
    const response = { setHeader: jest.fn() };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
      getHandler: () => ApiKeyGuard.prototype.canActivate,
      getClass: () => ApiKeyGuard,
    } as unknown as ExecutionContext;

    return { context, request, response };
  }

  beforeEach(() => {
    process.env.API_KEY = 'service-test-key';
    dataSource.query = jest.fn();
    reflector.getAllAndOverride = jest.fn();
    rateLimitService.consume = jest.fn().mockResolvedValue({
      allowed: true,
      retryAfterSeconds: 60,
    });
    guard = new ApiKeyGuard(dataSource, reflector, rateLimitService);
  });

  afterAll(() => {
    if (originalApiKey === undefined) delete process.env.API_KEY;
    else process.env.API_KEY = originalApiKey;
  });

  it('accepts the service key for an active app without credential scopes', async () => {
    dataSource.query = jest.fn().mockResolvedValue([{ id: 'app-id' }]);
    const { context, request } = createContext({
      'x-api-key': 'service-test-key',
      'x-app-id': 'public-app',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining("status = 'active'"),
      ['public-app'],
    );
    expect(request['applicationCredential']).toEqual({
      id: 'service-api-key',
      appId: 'app-id',
      scopes: [],
      serviceKey: true,
    });
    expect(reflector.getAllAndOverride).not.toHaveBeenCalled();
  });

  it('requires an active app slug when the service key is used', async () => {
    dataSource.query = jest.fn().mockResolvedValue([]);
    const { context } = createContext({
      'x-api-key': 'service-test-key',
      'x-app-id': 'missing-app',
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('does not allow the shared service key to set an app limit', async () => {
    const { context } = createContext(
      {
        'x-api-key': 'service-test-key',
        'x-app-id': 'public-app',
      },
      150,
    );

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('continues to enforce scopes on app credentials', async () => {
    const secret = 'app-credential-secret';
    dataSource.query = jest.fn().mockResolvedValue([
      {
        secret_hash: createHash('sha256').update(secret).digest('hex'),
        expires_at: null,
        revoked_at: null,
        app_id: 'app-id',
        scopes: ['auth:login'],
      },
    ]);
    reflector.getAllAndOverride = jest.fn().mockReturnValue(['users:create']);
    const { context } = createContext({
      'x-api-key': `credential-id.${secret}`,
      'x-app-id': 'public-app',
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('accepts any configured operation scope without also requiring auth:use', async () => {
    const secret = 'app-credential-secret';
    dataSource.query = jest.fn().mockResolvedValue([
      {
        secret_hash: createHash('sha256').update(secret).digest('hex'),
        expires_at: null,
        revoked_at: null,
        app_id: 'app-id',
        scopes: ['users:create'],
      },
    ]);
    reflector.getAllAndOverride = jest.fn((key: string) => {
      if (key === APP_SCOPES) return undefined;
      if (key === APP_ANY_SCOPES) return ['users:register', 'users:create'];
      return undefined;
    }) as unknown as Reflector['getAllAndOverride'];
    const { context, request } = createContext({
      'x-api-key': `credential-id.${secret}`,
      'x-app-id': 'public-app',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request['applicationCredential']).toEqual(
      expect.objectContaining({ scopes: ['users:create'] }),
    );
  });

  it('requires rate-limit:override before applying a custom limit', async () => {
    const secret = 'app-credential-secret';
    dataSource.query = jest.fn().mockResolvedValue([
      {
        secret_hash: createHash('sha256').update(secret).digest('hex'),
        expires_at: null,
        revoked_at: null,
        app_id: 'app-id',
        scopes: ['auth:login'],
      },
    ]);
    reflector.getAllAndOverride = jest.fn().mockReturnValue(['auth:login']);
    const { context } = createContext(
      {
        'x-api-key': `credential-id.${secret}`,
        'x-app-id': 'public-app',
      },
      150,
    );

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(rateLimitService.consume).not.toHaveBeenCalled();
  });

  it('applies an authorized app override to the existing route counter', async () => {
    const secret = 'app-credential-secret';
    dataSource.query = jest.fn().mockResolvedValue([
      {
        secret_hash: createHash('sha256').update(secret).digest('hex'),
        expires_at: null,
        revoked_at: null,
        app_id: 'app-id',
        scopes: ['auth:login', 'rate-limit:override'],
      },
    ]);
    reflector.getAllAndOverride = jest.fn().mockReturnValue(['auth:login']);
    const { context } = createContext(
      {
        'x-api-key': `credential-id.${secret}`,
        'x-app-id': 'public-app',
      },
      150,
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(rateLimitService.consume).toHaveBeenCalledWith(
      expect.stringContaining('app:app-id:'),
      150,
    );
  });
});
