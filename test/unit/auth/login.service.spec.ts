import { ForbiddenException } from '@nestjs/common';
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
import { PasswordCredentialService } from '../../../src/modules/auth/services/password-credential.service';
import { SessionFinalizerService } from '../../../src/modules/auth/services/session-finalizer.service';

const USER_ID = '7c47bd45-7ac4-4674-a667-34d53e72cd4d';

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
    lockSubject: jest.fn(),
    isLocked: jest.fn().mockResolvedValue(false),
    recordFailure: jest.fn(),
    recordSuccess: jest.fn(),
  };
  const devices = { recognize: jest.fn() };
  const auditLog = { execute: jest.fn() };
  const publishEvent = { execute: jest.fn() };
  const mfaCrypto = {
    digest: jest.fn((value: string) => Buffer.from(value)),
    generatePendingToken: jest.fn().mockReturnValue('pending-token'),
  };
  const rateLimits = { consume: jest.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 60 }) };
  const mfaPhone = { verifySignInCode: jest.fn().mockResolvedValue(false) };
  const mfaPasskey = { consumeSignInCeremony: jest.fn().mockResolvedValue(false) };
  let service: LoginService;

  const knownUser = {
    id: USER_ID,
    credential_version: 2,
    name: 'Alex Rivera',
    email: 'person@example.com',
    email_verified_at: new Date('2026-01-01T00:00:00.000Z'),
    password_hash: 'stored-hash',
  };
  const activeUser = {
    id: USER_ID,
    credential_version: 2,
    name: 'Alex Rivera',
    email: 'person@example.com',
    email_verified_at: new Date('2026-01-01T00:00:00.000Z'),
    status: 'active',
    is_banned: false,
    ban_expires_at: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    securityRules.checkIp.mockReset();
    process.env.JWT_SECRET = 'unit-test-secret';
    process.env.LOGIN_SUBJECT_HMAC_SECRET = 'unit-test-login-secret';
    (verifyPasswordHash as jest.Mock).mockResolvedValue(true);
    jwt.signAsync.mockResolvedValue('refresh-token');
    loginAttempts.lockSubject.mockResolvedValue(undefined);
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
    const passwordCredentials = new PasswordCredentialService(
      dataSource as unknown as DataSource,
      securityRules as never,
      loginAttempts as never,
    );
    const sessionFinalizer = new SessionFinalizerService(
      jwt as never,
      dataSource as unknown as DataSource,
      securityRules as never,
      loginAttempts as never,
      devices as never,
      auditLog as never,
      publishEvent as never,
      mfaCrypto as never,
      rateLimits as never,
      mfaPhone as never,
      mfaPasskey as never,
    );
    service = new LoginService(passwordCredentials, sessionFinalizer);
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
      expect.arrayContaining([result.sessionId, expect.any(String), USER_ID]),
    );
  });

  it('authenticates phone accounts with their verified app-local login phone', async () => {
    dataSource.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] : [{
        ...knownUser,
        email: null,
        login_method: 'phone',
        login_phone_number: '+6591234567',
      }],
    ));
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [{
        ...activeUser,
        email: null,
        login_method: 'phone',
        login_phone_number: '+6591234567',
        login_phone_verified_at: new Date(),
      }] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));

    const result = await service.execute({
      identifier: '+6591234567',
      password: 'long-password',
      appId: 'merchant',
    });

    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('users.login_phone_number = $2'),
      ['app-a', '+6591234567'],
    );
    expect(result).toMatchObject({ sessionId: expect.any(String), userName: 'Alex Rivera' });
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
    })).rejects.toMatchObject({
      response: {
        statusCode: 401,
        error: 'Unauthorized',
        message: 'The email, username, or password is incorrect.',
      },
    });
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth.sessions'),
      expect.anything(),
    );
  });

  it('returns the email verification code and app-local account ID after a valid password', async () => {
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [{ ...activeUser, email_verified_at: null }] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));

    await expect(service.execute({
      identifier: 'person@example.com',
      password: 'long-password',
      appId: 'merchant',
      ipAddress: '203.0.113.17',
    })).rejects.toMatchObject({
      status: 401,
      response: {
        code: 'EMAIL_VERIFICATION_REQUIRED',
        message: 'Verify your email address before signing in to this app.',
        details: { userId: USER_ID },
      },
    });
    expect(securityRules.checkIp).toHaveBeenCalledWith(tx, {
      applicationId: 'app-a',
      ipAddress: '203.0.113.17',
      operation: 'login',
    });
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth.sessions'),
      expect.anything(),
    );
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('auth.mfa_pending_signins'),
      expect.anything(),
    );
  });

  it('keeps wrong-password and unknown-account failures generic without verification details', async () => {
    (verifyPasswordHash as jest.Mock).mockResolvedValue(false);
    await expect(service.execute({
      identifier: 'person@example.com', password: 'wrong-password', appId: 'merchant',
    })).rejects.toMatchObject({
      status: 401,
      response: {
        statusCode: 401,
        error: 'Unauthorized',
        message: 'The email, username, or password is incorrect.',
      },
    });

    dataSource.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] : [],
    ));
    await expect(service.execute({
      identifier: 'unknown@example.com', password: 'wrong-password', appId: 'merchant',
    })).rejects.toMatchObject({
      status: 401,
      response: {
        statusCode: 401,
        error: 'Unauthorized',
        message: 'The email, username, or password is incorrect.',
      },
    });
  });

  it('does not include an account ID when an email verification request comes from a denied IP', async () => {
    const denied = new ForbiddenException({
      code: 'IP_RULE_DENIED',
      message: 'This request is not allowed from the current network.',
    });
    securityRules.checkIp.mockImplementation((manager: unknown) => {
      if (manager === dataSource.manager) return undefined;
      throw denied;
    });
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [{ ...activeUser, email_verified_at: null }] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));

    await expect(service.execute({
      identifier: 'person@example.com', password: 'long-password', appId: 'merchant',
      ipAddress: '203.0.113.17',
    })).rejects.toMatchObject({
      status: 403,
      response: { code: 'IP_RULE_DENIED' },
    });
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth.sessions'), expect.anything(),
    );
  });

  it('keeps unverified phone-account login responses free of email verification details', async () => {
    dataSource.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] : [{
        ...knownUser, email: null, login_method: 'phone', login_phone_number: '+6591234567',
      }],
    ));
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [{
        ...activeUser, email: null, login_method: 'phone', login_phone_number: '+6591234567',
        login_phone_verified_at: null,
      }] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));

    await expect(service.execute({
      identifier: '+6591234567', password: 'long-password', appId: 'merchant',
    })).rejects.toMatchObject({
      status: 401,
      response: {
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Verify your phone number before signing in to this app.',
      },
    });
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth.sessions'), expect.anything(),
    );
  });

  it('does not include email verification details for an inactive account', async () => {
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [{ ...activeUser, status: 'suspended', email_verified_at: null }] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));

    await expect(service.execute({
      identifier: 'person@example.com', password: 'long-password', appId: 'merchant',
    })).rejects.toMatchObject({
      status: 401,
      response: {
        statusCode: 401,
        error: 'Unauthorized',
        message: 'This account is currently unavailable. Contact the app administrator for help.',
      },
    });
  });

  it('does not include email verification details for a banned account', async () => {
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [{
        ...activeUser,
        is_banned: true,
        ban_expires_at: new Date(Date.now() + 60_000),
        email_verified_at: null,
      }] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));

    await expect(service.execute({
      identifier: 'person@example.com', password: 'long-password', appId: 'merchant',
    })).rejects.toMatchObject({
      status: 401,
      response: {
        statusCode: 401,
        error: 'Unauthorized',
        message: 'This account is currently unavailable. Contact the app administrator for help.',
      },
    });
  });

  it('rejects a password check captured before a concurrent credential reset', async () => {
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [{ ...activeUser, credential_version: 3 }] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));

    await expect(service.execute({
      identifier: 'person@example.com', password: 'long-password', appId: 'merchant',
    })).rejects.toMatchObject({ status: 401 });
    expect(tx.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO auth.sessions'), expect.anything());
  });

  it('keeps an active lock generic and does not check the password or extend the lock', async () => {
    loginAttempts.isLocked.mockResolvedValueOnce(true);

    await expect(service.execute({
      identifier: 'person@example.com',
      password: 'long-password',
      appId: 'merchant',
    })).rejects.toMatchObject({
      status: 401,
      response: { message: 'The email, username, or password is incorrect.' },
    });

    expect(verifyPasswordHash).not.toHaveBeenCalled();
    expect(loginAttempts.recordFailure).not.toHaveBeenCalled();
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth.sessions'),
      expect.anything(),
    );
  });

  it('serializes concurrent failures so only ten checks pass before the account locks', async () => {
    let held = false;
    let blocked = false;
    const waiters: Array<() => void> = [];
    let failures = 0;
    const acquire = async () => {
      if (!held) {
        held = true;
        return;
      }
      await new Promise<void>((resolve) => waiters.push(resolve));
    };
    const release = () => {
      const next = waiters.shift();
      if (next) next();
      else held = false;
    };

    dataSource.transaction.mockImplementation(async (callback: (manager: typeof tx) => unknown) => {
      try {
        return await callback(tx);
      } finally {
        release();
      }
    });
    loginAttempts.lockSubject.mockImplementation(acquire);
    loginAttempts.isLocked.mockImplementation(async () => blocked);
    loginAttempts.recordFailure.mockImplementation(async () => {
      failures += 1;
      if (failures >= 10) blocked = true;
      return blocked;
    });
    (verifyPasswordHash as jest.Mock).mockResolvedValue(false);

    const results = await Promise.allSettled(Array.from({ length: 15 }, () => service.execute({
      identifier: 'person@example.com',
      password: 'wrong-password',
      appId: 'merchant',
    })));

    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(failures).toBe(10);
    expect(verifyPasswordHash).toHaveBeenCalledTimes(10);
    expect(loginAttempts.recordFailure).toHaveBeenCalledTimes(10);
  });
});
