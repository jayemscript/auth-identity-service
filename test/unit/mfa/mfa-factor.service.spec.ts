import { ConflictException, ForbiddenException } from '@nestjs/common';
import { MfaFactorService } from '../../../src/modules/mfa/mfa-factor.service';
import { MfaThrottledException } from '../../../src/modules/mfa/mfa-throttled.exception';

describe('MfaFactorService authorization rules', () => {
  const service = new MfaFactorService({} as never, {} as never, {} as never, {} as never, { consume: jest.fn() } as never);

  it('allows first enrollment from a session created within ten minutes', () => {
    expect(() => service.requireRecentSession({
      createdAt: new Date(Date.now() - 9 * 60_000),
      mfaVerifiedAt: null,
    }, false)).not.toThrow();
  });

  it('requires an MFA-verified session within ten minutes for factor changes', () => {
    expect(() => service.requireRecentSession({
      createdAt: new Date(),
      mfaVerifiedAt: new Date(Date.now() - 11 * 60_000),
    }, true)).toThrow(ForbiddenException);

    expect(() => service.requireRecentSession({
      createdAt: new Date(Date.now() - 20 * 60_000),
      mfaVerifiedAt: new Date(),
    }, true)).not.toThrow();
  });

  it('rejects an old session when no factor is enrolled yet', () => {
    expect(() => service.requireRecentSession({
      createdAt: new Date(Date.now() - 10 * 60_000 - 1),
      mfaVerifiedAt: null,
    }, false)).toThrow(ForbiddenException);
  });

  it('applies the shared per-account limit before verifying an enrollment code', async () => {
    const transaction = jest.fn();
    const rateLimits = { consume: jest.fn().mockResolvedValue({ allowed: false, retryAfterSeconds: 17 }) };
    const limitedService = new MfaFactorService(
      { transaction } as never,
      {} as never,
      {} as never,
      {} as never,
      rateLimits as never,
    );

    await expect(limitedService.confirmTotpEnrollment({
      applicationId: 'app-id',
      userId: 'user-id',
      sessionId: 'session-id',
      enrollmentId: 'enrollment-id',
      code: '123456',
    })).rejects.toBeInstanceOf(MfaThrottledException);
    expect(rateLimits.consume).toHaveBeenCalledWith('mfa-verify:app-id:user-id', 5);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('activates TOTP only after valid codes from two different periods', async () => {
    const future = new Date(Date.now() + 60_000);
    const enrollment: Record<string, unknown> = {
      enrollment_id: 'enrollment-id',
      encrypted_secret: Buffer.from('encrypted-secret'),
      first_accepted_step: null,
      first_code_digest: null,
      attempt_count: 0,
      credential_version: '3',
      current_version: '3',
      expires_at: future,
      session_id: 'session-id',
      revoked_at: null,
      session_expires_at: future,
      hard_expires_at: future,
    };
    const tx = {
      query: jest.fn((sql: string) => Promise.resolve(
        sql.includes('FROM auth.mfa_enrollments e') ? [enrollment] : [],
      )),
    };
    const dataSource = {
      transaction: jest.fn((callback: (manager: typeof tx) => unknown) => callback(tx)),
    };
    const cryptography = {
      decryptSecret: jest.fn().mockReturnValue(Buffer.from('secret')),
      matchingTotpStep: jest.fn().mockResolvedValueOnce(100).mockResolvedValueOnce(101),
      digest: jest.fn().mockReturnValue(Buffer.from('first-code-digest')),
      sameDigest: jest.fn().mockReturnValue(false),
      nextTotpAt: jest.fn().mockReturnValue(new Date(Date.now() + 30_000).toISOString()),
    };
    const rateLimits = { consume: jest.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 60 }) };
    const mfa = new MfaFactorService(dataSource as never, cryptography as never, {} as never, {} as never, rateLimits as never);
    jest.spyOn(mfa, 'activateFactorInTransaction').mockResolvedValue(['backup-code-1']);

    await expect(mfa.confirmTotpEnrollment({
      applicationId: 'app-id', userId: 'user-id', sessionId: 'session-id',
      enrollmentId: 'enrollment-id', code: '111111',
    })).resolves.toEqual({ confirmed: false, nextCodeAt: expect.any(String) });
    expect(mfa.activateFactorInTransaction).not.toHaveBeenCalled();

    enrollment.first_accepted_step = 100;
    enrollment.first_code_digest = Buffer.from('first-code-digest');
    await expect(mfa.confirmTotpEnrollment({
      applicationId: 'app-id', userId: 'user-id', sessionId: 'session-id',
      enrollmentId: 'enrollment-id', code: '222222',
    })).resolves.toEqual({ backupCodes: ['backup-code-1'], signInRequired: true });
    expect(mfa.activateFactorInTransaction).toHaveBeenCalledWith(tx, expect.objectContaining({
      applicationId: 'app-id', userId: 'user-id', method: 'totp', lastAcceptedStep: 101,
    }));
  });

  it('uses returned session rows when publishing factor-activation revocations', async () => {
    const tx = {
      query: jest.fn((sql: string) => {
        if (sql.includes('to_regclass')) return Promise.resolve([{ present: false }]);
        if (sql.includes('UPDATE auth.sessions'))
          return Promise.resolve([[{ id: 'revoked-session-id' }], 1]);
        return Promise.resolve([]);
      }),
    };
    const auditLog = { execute: jest.fn().mockResolvedValue(undefined) };
    const publishEvent = { execute: jest.fn().mockResolvedValue(undefined) };
    const mfa = new MfaFactorService(
      {} as never,
      {} as never,
      auditLog as never,
      publishEvent as never,
      {} as never,
    );

    await mfa.activateFactorInTransaction(tx as never, {
      applicationId: 'app-id',
      userId: 'user-id',
      method: 'totp',
      lastAcceptedStep: 101,
      backupCodes: { codes: [], digests: [] },
    });

    expect(publishEvent.execute).toHaveBeenCalledWith(tx, expect.objectContaining({
      eventType: 'session.revoked',
      aggregateId: 'revoked-session-id',
      payload: expect.objectContaining({ sessionId: 'revoked-session-id' }),
    }));
  });

  it('preserves account-wide backup codes when another factor is added', async () => {
    const tx = {
      query: jest.fn((sql: string) => Promise.resolve(
        sql.includes('SELECT method FROM auth.mfa_factors') ? [{ method: 'totp' }] :
        sql.includes('to_regclass') ? [{ present: false }] :
        sql.includes('UPDATE auth.sessions') ? [[], 0] : [],
      )),
    };
    const cryptography = { createBackupCodes: jest.fn() };
    const mfa = new MfaFactorService(
      {} as never,
      cryptography as never,
      { execute: jest.fn() } as never,
      { execute: jest.fn() } as never,
      {} as never,
    );

    await expect(mfa.activateFactorInTransaction(tx as never, {
      applicationId: 'app-id', userId: 'user-id', method: 'sms', phoneNumber: '+15550123456',
    })).resolves.toEqual([]);

    expect(tx.query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT (application_id,user_id,method)'), expect.anything());
    expect(tx.query).not.toHaveBeenCalledWith(expect.stringContaining('DELETE FROM auth.mfa_backup_codes'), expect.anything());
    expect(cryptography.createBackupCodes).not.toHaveBeenCalled();
  });

  it('removes one method while preserving the remaining methods', async () => {
    const tx = {
      query: jest.fn((sql: string) => Promise.resolve(
        sql.includes('SELECT method FROM auth.mfa_factors')
          ? [{ method: 'totp' }, { method: 'sms' }, { method: 'passkey' }]
          : sql.includes('UPDATE auth.sessions') ? [[{ id: 'session-id' }], 1] : [],
      )),
    };
    const audit = { execute: jest.fn() };
    const publish = { execute: jest.fn() };
    const mfa = new MfaFactorService(
      { transaction: jest.fn((callback: (manager: typeof tx) => unknown) => callback(tx)) } as never,
      {} as never,
      audit as never,
      publish as never,
      {} as never,
    );
    jest.spyOn(mfa, 'lockAccountAndVerify').mockResolvedValue({
      loginIdentifier: 'user@example.test', credentialVersion: '3',
      session: { createdAt: new Date(), mfaVerifiedAt: new Date() },
    });

    await expect(mfa.removeMethod({
      applicationId: 'app-id', userId: 'user-id', sessionId: 'session-id',
      password: 'password', method: 'sms',
    })).resolves.toEqual({ methods: ['totp', 'passkey'], signInRequired: true });
    expect(tx.query).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 AND method = $3'),
      ['app-id', 'user-id', 'sms'],
    );
    expect(tx.query).not.toHaveBeenCalledWith(expect.stringContaining('DELETE FROM auth.mfa_passkey_credentials'), expect.anything());
    expect(publish.execute).toHaveBeenCalledWith(tx, expect.objectContaining({ eventType: 'session.revoked' }));
  });

  it('rejects removing the last enrolled method', async () => {
    const tx = { query: jest.fn().mockResolvedValue([{ method: 'totp' }]) };
    const mfa = new MfaFactorService(
      { transaction: jest.fn((callback: (manager: typeof tx) => unknown) => callback(tx)) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    jest.spyOn(mfa, 'lockAccountAndVerify').mockResolvedValue({
      loginIdentifier: 'user@example.test', credentialVersion: '3',
      session: { createdAt: new Date(), mfaVerifiedAt: new Date() },
    });

    await expect(mfa.removeMethod({
      applicationId: 'app-id', userId: 'user-id', sessionId: 'session-id',
      password: 'password', method: 'totp',
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.query).toHaveBeenCalledTimes(1);
  });
});
