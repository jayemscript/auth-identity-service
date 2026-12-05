import { UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
jest.mock('../../../src/auth/password-hashing', () => ({
  hashPassword: jest.fn().mockResolvedValue('dummy-hash'),
  verifyPasswordHash: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../../src/common/security/sign-access-token', () => ({
  signAccessToken: jest.fn().mockResolvedValue('access-token'),
}));
import { verifyPasswordHash } from '../../../src/auth/password-hashing';
import { LoginService } from '../../../src/modules/auth/services/login.service';

describe('LoginService', () => {
  const jwt = { signAsync: jest.fn().mockResolvedValue('refresh-token') };
  const tx = { query: jest.fn() };
  const dataSource = {
    manager: { query: jest.fn() },
    query: jest.fn(),
    transaction: jest.fn((callback: (manager: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  const securityRules = { checkIp: jest.fn() };
  const loginAttempts = {
    isLocked: jest.fn().mockResolvedValue(false),
    recordFailure: jest.fn(),
    recordSuccess: jest.fn(),
  };
  const devices = { recognize: jest.fn() };
  const auditLog = { execute: jest.fn() };
  const publishEvent = { execute: jest.fn() };
  let service: LoginService;

  const knownUser = {
    id: 'user-a',
    credential_version: 2,
    name: 'Alex Rivera',
    email_verified_at: new Date('2026-01-01T00:00:00.000Z'),
    password_hash: 'stored-hash',
  };
  const activeUser = {
    id: 'user-a',
    credential_version: 2,
    name: 'Alex Rivera',
    email_verified_at: new Date('2026-01-01T00:00:00.000Z'),
    status: 'active',
    is_banned: false,
    ban_expires_at: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = 'unit-test-secret';
    process.env.LOGIN_SUBJECT_HMAC_SECRET = 'unit-test-login-secret';
    (verifyPasswordHash as jest.Mock).mockResolvedValue(true);
    jwt.signAsync.mockResolvedValue('refresh-token');
    loginAttempts.isLocked.mockResolvedValue(false);
    dataSource.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [knownUser] : [],
    ));
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [activeUser] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));
    service = new LoginService(
      jwt as never,
      dataSource as unknown as DataSource,
      securityRules as never,
      loginAttempts as never,
      devices as never,
      auditLog as never,
      publishEvent as never,
    );
  });

  it('authenticates against the selected app identity and issues a session', async () => {
    const result = await service.execute({
      identifier: ' Person@Example.com ',
      password: 'long-password',
      appId: 'merchant',
    });

    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE users.application_id = $1'),
      ['app-a', 'person@example.com'],
    );
    expect(verifyPasswordHash).toHaveBeenCalledWith('stored-hash', 'long-password');
    expect(result).toMatchObject({
      sessionId: expect.any(String),
      userName: 'Alex Rivera',
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
    });
    expect(tx.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth.sessions'),
      expect.arrayContaining([result.sessionId, expect.any(String), 'user-a']),
    );
  });

  it('does not authenticate a matching identifier from a different app', async () => {
    dataSource.query.mockImplementation((sql: string, params?: unknown[]) =>
      Promise.resolve(sql.includes('apps.applications')
        ? [{ id: 'app-b' }]
        : params?.[0] === 'app-b' ? [] : [knownUser]),
    );

    await expect(service.execute({
      identifier: 'person@example.com',
      password: 'long-password',
      appId: 'customer',
    })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth.sessions'),
      expect.anything(),
    );
  });

  it('requires local email verification before creating a session', async () => {
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [{ ...activeUser, email_verified_at: null }] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));

    await expect(service.execute({
      identifier: 'person@example.com',
      password: 'long-password',
      appId: 'merchant',
    })).rejects.toMatchObject({
      status: 401,
      response: { message: 'Verify your email address before signing in to this app.' },
    });
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth.sessions'),
      expect.anything(),
    );
  });
});
