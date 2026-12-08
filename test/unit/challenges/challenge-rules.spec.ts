import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { CHALLENGE_PURPOSE_REGISTRY, isChallengePurpose } from '../../../src/modules/challenges/challenge-purpose.registry';
import { actionTokenExpiresAt, isCredentialVersionCurrent, isSelfDeletedAccountRecoverable } from '../../../src/modules/challenges/challenge-rules';
import { withMutationFallback } from '../../../src/modules/challenges/services/challenge-mutation.util';

describe('challenge purpose and lifecycle rules', () => {
  it('defines the app-local challenge purposes without per-purpose app scopes', () => {
    expect(Object.keys(CHALLENGE_PURPOSE_REGISTRY).sort()).toEqual([
      'account-deletion', 'account-recovery', 'account-unlock', 'device-verification', 'email-change',
      'email-verification', 'invitation', 'password-reset', 'passwordless-login', 'username-change',
    ]);
    expect(isChallengePurpose('email-verification')).toBe(true);
    expect(isChallengePurpose('magic-link')).toBe(false);
    expect(CHALLENGE_PURPOSE_REGISTRY['email-verification']).toMatchObject({
      methods: ['otp', 'token'], defaultMethod: 'otp',
      expirySeconds: { otp: 300, token: 900 }, maxAttempts: 5,
    });
    expect(CHALLENGE_PURPOSE_REGISTRY['account-deletion']).toMatchObject({
      methods: ['token'], defaultMethod: 'token',
    });
    expect(CHALLENGE_PURPOSE_REGISTRY['account-recovery']).toMatchObject({
      methods: ['token'], defaultMethod: 'token',
    });
  });

  it('caps action tokens at five minutes and the challenge expiry', () => {
    expect(actionTokenExpiresAt(10_000, 1_000_000)).toBe(310_000);
    expect(actionTokenExpiresAt(10_000, 20_000)).toBe(20_000);
  });

  it('matches credential versions exactly', () => {
    expect(isCredentialVersionCurrent('90071992547409931', '90071992547409931')).toBe(true);
    expect(isCredentialVersionCurrent('90071992547409932', '90071992547409931')).toBe(false);
    expect(isCredentialVersionCurrent('0', null)).toBe(false);
  });

  it('allows recovery only for self-deleted app accounts', () => {
    expect(isSelfDeletedAccountRecoverable({
      deletedAt: '2026-12-01T00:00:00Z', deletionReason: 'user_requested',
    })).toBe(true);
    expect(isSelfDeletedAccountRecoverable({
      deletedAt: '2026-12-01T00:00:00Z', deletionReason: 'registration_cleanup',
    })).toBe(false);
    expect(isSelfDeletedAccountRecoverable({
      deletedAt: null, deletionReason: 'user_requested',
    })).toBe(false);
    expect(isSelfDeletedAccountRecoverable({
      deletedAt: null, deletionReason: null,
    })).toBe(false);
  });

  it('preserves expected mutation errors and maps unknown failures to safe fallbacks', async () => {
    await expect(withMutationFallback(async () => 'changed')).resolves.toBe('changed');
    await expect(withMutationFallback(async () => { throw new ForbiddenException(); }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(withMutationFallback(async () => { throw { code: '23505' }; }))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(withMutationFallback(async () => { throw new Error('internal detail'); }))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
