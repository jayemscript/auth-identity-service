import { UnauthorizedException } from '@nestjs/common';
jest.mock('../../../src/common/security/sign-access-token', () => ({
  signAccessToken: jest.fn().mockResolvedValue('access-token'),
}));
import { SessionFinalizerService } from '../../../src/modules/auth/services/session-finalizer.service';

describe('SessionFinalizerService', () => {
  const tx = { query: jest.fn() };
  const dataSource = {
    transaction: jest.fn((callback: (manager: typeof tx) => unknown) => callback(tx)),
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('refresh-token') };
  const securityRules = { checkIp: jest.fn() };
  const loginAttempts = {
    lockSubject: jest.fn(), isLocked: jest.fn().mockResolvedValue(false),
    recordSuccess: jest.fn(),
  };
  const devices = {
    isVerified: jest.fn().mockResolvedValue(false),
    recognize: jest.fn().mockResolvedValue({ deviceId: 'device-row', isNew: false }),
    markVerified: jest.fn(),
  };
  const audit = { execute: jest.fn() };
  const publish = { execute: jest.fn() };
  const mfaCrypto = {
    digest: jest.fn((value: string) => Buffer.from(value)),
    generatePendingToken: jest.fn().mockReturnValue('pending-token'),
  };
  const rateLimits = { consume: jest.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 60 }) };
  const mfaPhone = { verifySignInCode: jest.fn().mockResolvedValue(false) };
  const mfaPasskey = { consumeSignInCeremony: jest.fn().mockResolvedValue(false) };
  let service: SessionFinalizerService;

  const user = {
    id: 'user-a', name: 'Alex', email: 'alex@example.test', credential_version: '3',
    email_verified_at: new Date(), status: 'active', is_banned: false, ban_expires_at: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.LOGIN_SUBJECT_HMAC_SECRET = 'unit-test-login-secret';
    process.env.JWT_SECRET = 'unit-test-jwt-secret';
    loginAttempts.isLocked.mockResolvedValue(false);
    devices.isVerified.mockResolvedValue(false);
    devices.recognize.mockResolvedValue({ deviceId: 'device-row', isNew: false });
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [user] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));
    service = new SessionFinalizerService(
      jwt as never, dataSource as never, securityRules as never,
      loginAttempts as never, devices as never, audit as never, publish as never,
      mfaCrypto as never, rateLimits as never, mfaPhone as never, mfaPasskey as never,
    );
  });

  it('does not create a session, record password success, or trust an observed device before proof', async () => {
    const result = await service.execute({
      appId: 'app-a', appSlug: 'merchant', userId: 'user-a', credentialVersion: '3',
      expectedLoginContact: { method: 'email', value: 'alex@example.test' }, identifierHash: 'a'.repeat(64),
      deviceId: 'device_12345678901234567890', requireVerifiedDevice: true,
      recordPasswordSuccess: true,
    });

    expect(result).toBeUndefined();
    expect(tx.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO auth.sessions'), expect.anything());
    expect(loginAttempts.recordSuccess).not.toHaveBeenCalled();
    expect(devices.recognize).not.toHaveBeenCalled();
    expect(devices.markVerified).not.toHaveBeenCalled();
  });

  it('returns an MFA continuation before creating a session for an enrolled account', async () => {
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [user] :
      sql.includes('auth.mfa_factors') ? [{ method: 'totp' }, { method: 'sms' }, { method: 'passkey' }] :
      sql.includes('count(*)') ? [{ count: 1 }] : [],
    ));

    const result = await service.execute({
      appId: 'app-a', appSlug: 'merchant', userId: 'user-a', credentialVersion: '3',
      expectedLoginContact: { method: 'email', value: 'alex@example.test' }, identifierHash: 'a'.repeat(64), recordPasswordSuccess: true,
    });

    expect(result).toMatchObject({
      kind: 'mfa-required', pendingToken: 'pending-token',
      methods: ['totp', 'sms', 'passkey', 'backup-code'],
    });
    expect(tx.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO auth.sessions'), expect.anything());
    expect(loginAttempts.recordSuccess).not.toHaveBeenCalled();
  });

  it('keeps the unverified-email response generic for other session finalization callers', async () => {
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [{ ...user, email_verified_at: null }] :
      sql.includes('count(*)') ? [{ count: 0 }] : [],
    ));

    await expect(service.execute({
      appId: 'app-a', appSlug: 'merchant', userId: 'user-a', credentialVersion: '3',
      expectedLoginContact: { method: 'email', value: 'alex@example.test' },
    })).rejects.toMatchObject({
      status: 401,
      response: {
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Verify your email address before signing in to this app.',
      },
    });
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO auth.sessions'), expect.anything(),
    );
    expect(tx.query).not.toHaveBeenCalledWith(
      expect.stringContaining('auth.mfa_pending_signins'), expect.anything(),
    );
  });

  it('rejects a passwordless completion after the credential version changes', async () => {
    await expect(service.execute({
      appId: 'app-a', appSlug: 'merchant', userId: 'user-a', credentialVersion: '2',
      expectedLoginContact: { method: 'email', value: 'alex@example.test' },
    })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO auth.sessions'), expect.anything());
  });

  it('marks a device verified in the same transaction that creates the session', async () => {
    const result = await service.execute({
      appId: 'app-a', appSlug: 'merchant', userId: 'user-a', credentialVersion: '3',
      expectedLoginContact: { method: 'email', value: 'alex@example.test' }, deviceId: 'device_12345678901234567890',
      recordPasswordSuccess: true, markDeviceVerified: true,
    });

    expect(result).toMatchObject({ sessionId: expect.any(String), accessToken: 'access-token', refreshToken: 'refresh-token' });
    expect(devices.recognize).toHaveBeenCalled();
    expect(devices.markVerified).toHaveBeenCalledWith(tx, expect.objectContaining({
      applicationId: 'app-a', userId: 'user-a', credentialVersion: '3',
    }));
    expect(tx.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO auth.sessions'), expect.anything());
    expect(loginAttempts.recordSuccess).toHaveBeenCalled();
  });

  it('reuses a current device verification and keeps the existing three-session eviction rule', async () => {
    devices.isVerified.mockResolvedValue(true);
    tx.query.mockImplementation((sql: string) => Promise.resolve(
      sql.includes('apps.applications') ? [{ id: 'app-a' }] :
      sql.includes('identity.users') ? [user] :
      sql.includes('count(*)') ? [{ count: 3 }] :
      sql.includes('SELECT id FROM auth.sessions') ? [{ id: 'old-session' }] : [],
    ));

    const result = await service.execute({
      appId: 'app-a', appSlug: 'merchant', userId: 'user-a', credentialVersion: '3',
      expectedLoginContact: { method: 'email', value: 'alex@example.test' }, deviceId: 'device_12345678901234567890',
      recordPasswordSuccess: true, requireVerifiedDevice: true,
    });

    expect(result).toMatchObject({ sessionId: expect.any(String) });
    expect(devices.isVerified).toHaveBeenCalled();
    expect(devices.markVerified).not.toHaveBeenCalled();
    expect(tx.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE auth.sessions SET revoked_at'), [
      'old-session', 'app-a',
    ]);
    expect(publish.execute).toHaveBeenCalledWith(tx, expect.objectContaining({
      eventType: 'session.revoked', aggregateId: 'old-session',
    }));
  });

  it('keeps failed MFA attempts retryable until the fifth attempt', async () => {
    const pending = { id: 'pending-id', attempt_count: 0 };

    await expect((service as any).recordInvalidMfaAttempt(tx, pending))
      .resolves.toEqual({ invalidAttemptsRemaining: 4 });
    await expect((service as any).recordInvalidMfaAttempt(tx, { ...pending, attempt_count: 3 }))
      .resolves.toEqual({ invalidAttemptsRemaining: 1 });
    await expect((service as any).recordInvalidMfaAttempt(tx, { ...pending, attempt_count: 4 }))
      .resolves.toEqual({ invalidAttemptsRemaining: 0 });

    expect(tx.query).toHaveBeenCalledWith(
      expect.stringContaining('attempt_count = $2::smallint'),
      ['pending-id', 5],
    );
  });
});
