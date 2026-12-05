import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { ChallengeStoreService } from '../../../src/modules/challenges/services/challenge-store.service';
import { ChallengeCryptographyService } from '../../../src/modules/challenges/services/challenge-cryptography.service';
import { ChallengeVerificationService } from '../../../src/modules/challenges/services/challenge-verification.service';
import { ActionTokenClaimService } from '../../../src/modules/challenges/services/action-token-claim.service';
import { challengeOperation, tokenChallenge } from './challenge-test-fixtures';

describe('challenge proof and action-token business functions', () => {
  let store: ChallengeStoreService;
  let cryptography: ChallengeCryptographyService;
  let verify: ChallengeVerificationService;
  let claim: ActionTokenClaimService;
  const now = 2_000_000;

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
    store = new ChallengeStoreService();
    cryptography = new ChallengeCryptographyService({
      get: () => 'test-challenge-secret-which-is-long-enough',
    } as never);
    verify = new ChallengeVerificationService(
      { claim: jest.fn() } as never,
      store,
      cryptography,
    );
    claim = new ActionTokenClaimService(store, cryptography);
  });

  afterEach(() => jest.restoreAllMocks());

  it('exchanges one correct proof for one app- and purpose-bound action token', async () => {
    store.issueToken(tokenChallenge({
      id: 'token_one',
      expiresAt: now + 60_000,
      proofDigest: cryptography.digest('proof-value-001'),
    }));
    const verified = await verify.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'token_one',
      proof: 'proof-value-001',
    });
    expect(verified.actionToken).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(Date.parse(verified.expiresAt)).toBe(now + 60_000);

    const action = await claim.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'token_one',
      actionToken: verified.actionToken,
    });
    expect(action).toMatchObject({
      appId: 'app-id', purpose: 'email-verification', userId: 'user-1',
    });
    expect(() => claim.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'token_one',
      actionToken: verified.actionToken,
    })).toThrow(BadRequestException);
  });

  it('rejects wrong app, purpose, and proof with the same unusable-proof response', async () => {
    store.issueToken(tokenChallenge({
      id: 'token_two',
      expiresAt: now + 60_000,
      proofDigest: cryptography.digest('correct-proof'),
    }));
    for (const input of [
      { appId: 'other-app', purpose: 'email-verification' as const, proof: 'correct-proof' },
      { appId: 'app-id', purpose: 'password-reset' as const, proof: 'correct-proof' },
      { appId: 'app-id', purpose: 'email-verification' as const, proof: 'wrong-proof' },
    ]) {
      await expect(verify.execute({ ...input, challengeId: 'token_two' }))
        .rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(verify.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'token_two', proof: 'correct-proof',
    })).resolves.toHaveProperty('actionToken');
  });

  it('stores a verified operation against its original purpose and target', () => {
    const operation = challengeOperation({
      purpose: 'email-change', target: 'new@example.test',
      data: { newEmail: 'new@example.test' }, sessionId: 'session-1',
    });
    store.saveAction({
      id: 'otp_action', digest: cryptography.digest('action-secret'),
      operation, expiresAt: now + 30_000,
    });
    expect(store.claimAction({
      id: 'otp_action', appId: 'app-id', purpose: 'email-change',
      digest: cryptography.digest('action-secret'), sessionId: 'other-session', now,
    })).toBeUndefined();
    expect(store.claimAction({
      id: 'otp_action', appId: 'app-id', purpose: 'email-change',
      digest: cryptography.digest('action-secret'), sessionId: 'session-1', now,
    })).toMatchObject({ target: 'new@example.test', data: { newEmail: 'new@example.test' } });
  });

  it('does not let another user session verify a session-bound challenge', async () => {
    store.issueToken(tokenChallenge({
      id: 'token_session_bound',
      purpose: 'email-change',
      sessionId: 'session-1',
      expiresAt: now + 60_000,
      proofDigest: cryptography.digest('session-proof'),
    }));
    await expect(verify.execute({
      appId: 'app-id', purpose: 'email-change', challengeId: 'token_session_bound',
      proof: 'session-proof', sessionId: 'other-session',
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(verify.execute({
      appId: 'app-id', purpose: 'email-change', challengeId: 'token_session_bound',
      proof: 'session-proof', sessionId: 'session-1',
    })).resolves.toHaveProperty('actionToken');
  });

  it('exchanges a successfully claimed database OTP for a memory action token', async () => {
    const operation = challengeOperation();
    const claimOtp = jest.fn().mockResolvedValue({ operation, expiresAt: now + 180_000 });
    const otpVerifier = new ChallengeVerificationService(
      { claim: claimOtp } as never,
      store,
      cryptography,
    );
    const verified = await otpVerifier.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'otp_persisted',
      proof: '001234',
    });
    expect(claimOtp).toHaveBeenCalledWith(expect.objectContaining({
      challengeId: 'otp_persisted', appId: 'app-id', purpose: 'email-verification',
      proofDigest: cryptography.digest('001234'), now: new Date(now),
    }));
    expect(Date.parse(verified.expiresAt)).toBe(now + 180_000);
    expect(claim.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'otp_persisted',
      actionToken: verified.actionToken,
    })).toMatchObject({ userId: 'user-1' });
  });

  it('uses a generic invalid-proof error and a safe unavailable fallback for OTP storage failures', async () => {
    const rejectedOtp = new ChallengeVerificationService(
      { claim: jest.fn().mockResolvedValue(undefined) } as never,
      store,
      cryptography,
    );
    await expect(rejectedOtp.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'otp_invalid', proof: '001234',
    })).rejects.toBeInstanceOf(BadRequestException);

    const unavailableOtp = new ChallengeVerificationService(
      { claim: jest.fn().mockRejectedValue(new Error('database unavailable')) } as never,
      store,
      cryptography,
    );
    await expect(unavailableOtp.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'otp_uncertain', proof: '001234',
    })).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
