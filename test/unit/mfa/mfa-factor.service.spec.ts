import { ForbiddenException } from '@nestjs/common';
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
});
