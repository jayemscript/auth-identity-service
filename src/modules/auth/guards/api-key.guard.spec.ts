import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { ApiKeyGuard } from './api-key.guard';

describe('ApiKeyGuard', () => {
  const originalApiKey = process.env.API_KEY;
  const dataSource = { query: jest.fn() } as unknown as DataSource;
  const reflector = {
    getAllAndOverride: jest.fn(),
  } as unknown as Reflector;
  let guard: ApiKeyGuard;

  function createContext(headers: Record<string, string>) {
    const request = {
      header: (name: string) => headers[name.toLowerCase()],
    } as unknown as Request;
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => ApiKeyGuard.prototype.canActivate,
      getClass: () => ApiKeyGuard,
    } as unknown as ExecutionContext;

    return { context, request };
  }

  beforeEach(() => {
    process.env.API_KEY = 'service-test-key';
    dataSource.query = jest.fn();
    reflector.getAllAndOverride = jest.fn();
    guard = new ApiKeyGuard(dataSource, reflector);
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
});
