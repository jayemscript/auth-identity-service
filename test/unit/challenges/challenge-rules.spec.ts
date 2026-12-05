import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { resolvePurposeScope } from '../../../src/common/security/app-scopes';
import { CHALLENGE_PURPOSE_REGISTRY, isChallengePurpose } from '../../../src/modules/challenges/challenge-purpose.registry';
import { actionTokenExpiresAt, isCredentialVersionCurrent, resolveRecoveryMode } from '../../../src/modules/challenges/challenge-rules';
import { withMutationFallback } from '../../../src/modules/challenges/services/challenge-mutation.util';
import {
  BOOTSTRAP_STARTER_SCOPES,
  missingBootstrapScopes,
} from '../../../src/modules/system/commands/starter-scopes';

describe('challenge purpose and lifecycle rules', () => {
  it('maps every typed purpose to its purpose scope', () => {
    for (const [purpose, definition] of Object.entries(CHALLENGE_PURPOSE_REGISTRY))
      expect(resolvePurposeScope(purpose)).toBe(definition.appScope);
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

  it('reconciles starter scopes idempotently without removing assigned scopes', () => {
    const existing = ['auth:login', 'custom:reports'];
    const missing = missingBootstrapScopes(existing);
    expect(missing).toEqual(BOOTSTRAP_STARTER_SCOPES.filter(
      (scope) => !existing.includes(scope),
    ));
    expect(missingBootstrapScopes([...existing, ...missing])).toEqual([]);
    expect(existing).toContain('custom:reports');
    expect(missingBootstrapScopes([], ['users:verify-email', 'users:verify-email']))
      .toEqual(['users:verify-email']);
  });

  it('allows recovery only for a self-deleted identity or its account-deleted grant', () => {
    expect(resolveRecoveryMode({
      deletedAt: '2026-12-01T00:00:00Z', deletionReason: 'user_requested',
      grantStatus: 'revoked', revocationReason: 'account_deleted',
    })).toBe('identity');
    expect(resolveRecoveryMode({
      deletedAt: null, deletionReason: null,
      grantStatus: 'revoked', revocationReason: 'account_deleted',
    })).toBe('app-grant');
    expect(resolveRecoveryMode({
      deletedAt: '2026-12-01T00:00:00Z', deletionReason: 'registration_cleanup',
      grantStatus: 'revoked', revocationReason: 'account_deleted',
    })).toBeUndefined();
    expect(resolveRecoveryMode({
      deletedAt: null, deletionReason: null,
      grantStatus: 'revoked', revocationReason: null,
    })).toBeUndefined();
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
