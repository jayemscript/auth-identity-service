import { BadRequestException } from '@nestjs/common';
import { TotpRecoveryService } from '../../../src/modules/mfa/totp-recovery.service';

describe('TotpRecoveryService', () => {
  const pendingToken = 'pending-token';
  const future = new Date(Date.now() + 60_000);
  const pending = {
    id: 'pending-id',
    user_id: 'user-id',
    credential_version: '2',
    current_version: '2',
    token_digest: Buffer.from('pending-digest'),
    device_hash: null,
    attempt_count: 0,
    primary_method: 'password',
    expires_at: future,
    consumed_at: null,
    email_verified_at: new Date(),
    deleted_at: null,
    status: 'active',
    is_banned: false,
    ban_expires_at: null,
    email: 'user@example.test',
  };

  function createService(options: { validProof?: boolean; boundDeviceHash?: Buffer } = {}) {
    const dbQuery = jest.fn().mockResolvedValue([{ user_id: 'user-id' }]);
    const txQuery = jest.fn(async (sql: string) => {
      if (sql.includes('FROM auth.mfa_recovery_enrollments e'))
        return [{
          id: 'recovery-enrollment-id', user_id: 'user-id', application_id: 'app-id',
          recovery_digest: Buffer.from('recovery-hash'), credential_version: '2', current_version: '2',
          encrypted_secret: Buffer.from('encrypted-secret'), device_hash: null, expires_at: future,
          attempt_count: 0, first_accepted_step: 100, first_code_digest: Buffer.from('first-code'),
          email: 'user@example.test', deleted_at: null, status: 'active', is_banned: false,
          ban_expires_at: null,
        }];
      if (sql.includes('SELECT id FROM auth.mfa_factors')) return [{ id: 'totp-factor-id' }];
      if (sql.includes('UPDATE auth.sessions') && sql.includes('RETURNING id')) return [[{ id: 'session-id' }], 1];
      if (sql.includes('FROM challenges.otp_challenges') && sql.includes('FOR UPDATE'))
        return [{
          challenge_id: 'otp-id',
          user_id: 'user-id',
          target: 'pending-id',
          proof_digest: 'proof-digest',
          operation_data: { pendingDigest: Buffer.from('pending-hash').toString('hex'), deviceHash: options.boundDeviceHash?.toString('hex') ?? null },
          expires_at: future,
          attempt_count: 0,
          max_attempts: 5,
          consumed_at: null,
        }];
      if (sql.includes('FROM auth.mfa_pending_signins'))
        return [{ ...pending, device_hash: options.boundDeviceHash }];
      return [];
    });
    const db = {
      query: dbQuery,
      transaction: jest.fn(async (callback: (manager: { query: typeof txQuery }) => Promise<unknown>) =>
        callback({ query: txQuery })),
    };
    const mfa = {
      digest: jest.fn((value: string) => Buffer.from(value === pendingToken ? 'pending-hash' : 'recovery-hash')),
      sameDigest: jest.fn((value: string) => value === pendingToken),
      generateTotpSecret: jest.fn(() => Buffer.from('totp-secret')),
      encryptSecret: jest.fn(() => Buffer.from('encrypted-secret')),
      totpUri: jest.fn(() => 'otpauth://totp/test'),
      createBackupCodes: jest.fn(() => ({ codes: ['backup'], digests: [Buffer.from('backup-digest')] })),
      decryptSecret: jest.fn(() => Buffer.from('totp-secret')),
      matchingTotpStep: jest.fn().mockResolvedValue(102),
      nextTotpAt: jest.fn(() => new Date(Date.now() + 30_000).toISOString()),
    };
    const challenges = {
      digest: jest.fn(() => 'proof-digest'),
      matchesDigest: jest.fn(() => options.validProof ?? true),
    };
    const rateLimits = { consume: jest.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 60 }) };
    const audit = { execute: jest.fn().mockResolvedValue(undefined) };
    const devices = { deviceDigest: jest.fn(() => '6465766963652d68617368') };
    const publishEvent = { execute: jest.fn().mockResolvedValue(undefined) };
    return {
      service: new TotpRecoveryService(db as never, mfa as never, challenges as never, rateLimits as never, audit as never, devices as never, publishEvent as never),
      db,
      txQuery,
      mfa,
      challenges,
      rateLimits,
      publishEvent,
    };
  }

  it('consumes a valid email OTP and returns setup permission without session tokens', async () => {
    const { service, txQuery } = createService();
    const result = await service.verify('app-id', 'otp-id', pendingToken, '123456');

    expect(result).toHaveProperty('recoveryId');
    expect(result).toHaveProperty('otpauthUri');
    expect(result).not.toHaveProperty('accessToken');
    expect(result).not.toHaveProperty('refreshToken');
    expect(txQuery.mock.calls.some(([sql]) => String(sql).includes("SET consumed_at = now(), proof_digest = ''"))).toBe(true);
  });

  it('commits an invalid proof attempt before returning the retryable error', async () => {
    const { service, txQuery } = createService({ validProof: false });

    await expect(service.verify('app-id', 'otp-id', pendingToken, '000000')).rejects.toBeInstanceOf(BadRequestException);
    expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('attempt_count = attempt_count + 1'))).toBe(true);
  });

  it('rejects a missing device ID for a device-bound recovery', async () => {
    const { service } = createService({ boundDeviceHash: Buffer.from('device-hash') });

    await expect(service.verify('app-id', 'otp-id', pendingToken, '123456')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('publishes each revoked session using the UPDATE RETURNING row ID', async () => {
    const { service, publishEvent } = createService();

    const result = await service.confirm('app-id', 'recovery-id', '654321');

    expect(result).toMatchObject({ signInRequired: true });
    const revokedEvent = publishEvent.execute.mock.calls
      .map(([, event]) => event)
      .find((event) => event.eventType === 'session.revoked');
    expect(revokedEvent).toMatchObject({ aggregateType: 'session', aggregateId: 'session-id' });
  });
});
