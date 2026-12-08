import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
jest.mock('../../../auth/better-auth', () => ({
  auth: { api: { signJWT: jest.fn().mockResolvedValue({ token: 'new-access' }) } },
}));
import { RefreshSessionService } from './refresh-session.service';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';

describe('RefreshSessionService', () => {
  const verifyAsync = jest.fn();
  const signAsync = jest.fn();
  const transactionQuery = jest.fn();
  const auditExecute = jest.fn();
  const eventExecute = jest.fn();
  const now = new Date('2026-12-05T12:00:00.000Z');
  const dataSource = {
    transaction: jest.fn(
      (callback: (manager: { query: jest.Mock }) => unknown) =>
        callback({ query: transactionQuery }),
    ),
  };
  let service: RefreshSessionService;

  function sessionRow(overrides: Record<string, unknown> = {}) {
    return {
      generation: 2,
      idleExpiry: new Date(now.getTime() + 60_000),
      hardExpiry: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
      login_contact_verified: true,
      application_id: 'app-1',
      slug: 'shop',
      ...overrides,
    };
  }

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(now);
    jest.clearAllMocks();
    verifyAsync.mockResolvedValue({
      sub: 'user-1',
      sid: 'session-1',
      aud: 'shop',
      typ: 'refresh',
      generation: 2,
    });
    signAsync.mockResolvedValue('new-refresh');
    transactionQuery.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('UPDATE auth.sessions SET revoked_at') ? [{ id: 'session-1' }] :
      sql.includes('FROM apps.applications') ? [{ id: 'app-1' }] :
      sql.includes('FROM auth.sessions') ? [sessionRow()] : [],
    ));
    service = new RefreshSessionService(
      { verifyAsync, signAsync } as unknown as JwtService,
      dataSource as unknown as DataSource,
      { execute: auditExecute } as unknown as AuditLogService,
      { execute: eventExecute } as unknown as PublishDomainEventService,
    );
  });

  afterEach(() => jest.useRealTimers());

  it('rotates the refresh generation and caps idle expiry at the shared defaults', async () => {
    await expect(service.execute('old-refresh', 'shop')).resolves.toMatchObject({
      sessionId: 'session-1',
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
    });
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery.mock.calls.some(([sql]) =>
      String(sql).includes('SET refresh_generation = $1, expires_at = $2, last_refreshed_at = $3'),
    )).toBe(true);
    expect(signAsync.mock.calls[0][0]).toMatchObject({
      typ: 'refresh',
      generation: 3,
    });
    expect(signAsync.mock.calls[0][1].expiresIn).toBe(7 * 24 * 60 * 60);
  });

  it('rejects unverified accounts before rotating a session', async () => {
    transactionQuery.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('FROM apps.applications') ? [{ id: 'app-1' }] :
      sql.includes('FROM auth.sessions') ? [sessionRow({ login_contact_verified: false })] : [],
    ));
    await expect(service.execute('old-refresh', 'shop')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(signAsync).not.toHaveBeenCalled();
  });

  it('always revokes a session when a refresh token generation is reused', async () => {
    transactionQuery.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('UPDATE auth.sessions SET revoked_at') ? [{ id: 'session-1' }] :
      sql.includes('FROM apps.applications') ? [{ id: 'app-1' }] :
      sql.includes('FROM auth.sessions') ? [sessionRow({ generation: 3 })] : [],
    ));
    await expect(service.execute('old-refresh', 'shop')).rejects.toMatchObject({
      status: 401,
    });
    expect(transactionQuery.mock.calls.some(([sql]) =>
      String(sql).includes('UPDATE auth.sessions SET revoked_at'),
    )).toBe(true);
    expect(auditExecute).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      changes: { sessionId: 'session-1', reason: 'refresh_token_reuse' },
    }));
    expect(eventExecute).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      payload: expect.objectContaining({ reason: 'refresh_token_reuse' }),
    }));
    expect(signAsync).not.toHaveBeenCalled();
  });
});
