import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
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
      { query: jest.fn() } as never,
      { deviceDigest: jest.fn() } as never,
    );
    claim = new ActionTokenClaimService(store, cryptography, { deviceDigest: jest.fn() } as never);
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

  it('does not consume a passwordless proof when the request uses another device', async () => {
    store.issueToken(tokenChallenge({
      id: 'token_device_bound',
      purpose: 'passwordless-login',
      data: { deviceDigest: 'digest-for-original-device' },
      expiresAt: now + 60_000,
      proofDigest: cryptography.digest('mailbox-proof'),
    }));
    const devices = { deviceDigest: jest.fn().mockReturnValue('digest-for-other-device') };
    const verifier = new ChallengeVerificationService(
      { claim: jest.fn() } as never,
      store,
      cryptography,
      { query: jest.fn() } as never,
      devices as never,
    );

    await expect(verifier.execute({
      appId: 'app-id', purpose: 'passwordless-login', challengeId: 'token_device_bound',
      proof: 'mailbox-proof', deviceId: 'device_12345678901234567890', verifyDeviceBinding: true,
    })).rejects.toBeInstanceOf(BadRequestException);

    devices.deviceDigest.mockReturnValue('digest-for-original-device');
    await expect(verifier.execute({
      appId: 'app-id', purpose: 'passwordless-login', challengeId: 'token_device_bound',
      proof: 'mailbox-proof', deviceId: 'device_12345678901234567890', verifyDeviceBinding: true,
    })).resolves.toHaveProperty('actionToken');
  });

  it('keeps an action token unused after a passwordless completion supplies another device', () => {
    store.saveAction({
      id: 'token_device_action',
      digest: cryptography.digest('device-action-token'),
      operation: challengeOperation({
        purpose: 'passwordless-login',
        data: { deviceDigest: 'digest-for-original-device' },
      }),
      expiresAt: now + 60_000,
    });
    const devices = { deviceDigest: jest.fn().mockReturnValue('digest-for-other-device') };
    const deviceClaim = new ActionTokenClaimService(store, cryptography, devices as never);

    expect(() => deviceClaim.execute({
      appId: 'app-id', purpose: 'passwordless-login', challengeId: 'token_device_action',
      actionToken: 'device-action-token', deviceId: 'device_12345678901234567890', verifyDeviceBinding: true,
    })).toThrow(BadRequestException);

    devices.deviceDigest.mockReturnValue('digest-for-original-device');
    expect(deviceClaim.execute({
      appId: 'app-id', purpose: 'passwordless-login', challengeId: 'token_device_action',
      actionToken: 'device-action-token', deviceId: 'device_12345678901234567890', verifyDeviceBinding: true,
    })).toMatchObject({ purpose: 'passwordless-login' });
  });

  it('exchanges a successfully claimed database OTP for a memory action token', async () => {
    const operation = challengeOperation();
    const claimOtp = jest.fn().mockResolvedValue({ operation, expiresAt: now + 180_000 });
    const otpVerifier = new ChallengeVerificationService(
      { claim: claimOtp } as never,
      store,
      cryptography,
      { query: jest.fn() } as never,
      { deviceDigest: jest.fn() } as never,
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
      { query: jest.fn() } as never,
      { deviceDigest: jest.fn() } as never,
    );
    await expect(rejectedOtp.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'otp_invalid', proof: '001234',
    })).rejects.toBeInstanceOf(BadRequestException);

    const unavailableOtp = new ChallengeVerificationService(
      { claim: jest.fn().mockRejectedValue(new Error('database unavailable')) } as never,
      store,
      cryptography,
      { query: jest.fn() } as never,
      { deviceDigest: jest.fn() } as never,
    );
    await expect(unavailableOtp.execute({
      appId: 'app-id', purpose: 'email-verification', challengeId: 'otp_uncertain', proof: '001234',
    })).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('returns the original lock expiry only after a current account-unlock proof', async () => {
    const lockedUntil = new Date(now + 240_000).toISOString();
    store.issueToken(tokenChallenge({
      id: 'token_unlock',
      purpose: 'account-unlock',
      target: 'lockout-1',
      data: { lockoutId: 'lockout-1', lockedUntil },
      credentialVersion: '2',
      expiresAt: now + 300_000,
      proofDigest: cryptography.digest('unlock-proof'),
    }));
    const dataSource = {
      query: jest.fn().mockResolvedValue([{ locked_until: new Date(lockedUntil) }]),
    };
    verify = new ChallengeVerificationService(
      { claim: jest.fn() } as never,
      store,
      cryptography,
      dataSource as never,
      { deviceDigest: jest.fn() } as never,
    );

    const result = await verify.execute({
      appId: 'app-id',
      purpose: 'account-unlock',
      challengeId: 'token_unlock',
      proof: 'unlock-proof',
    });

    expect(result.lockedUntil).toBe(lockedUntil);
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('date_trunc(\'milliseconds\', lockout.locked_until) = $6::timestamptz'),
      ['lockout-1', 'app-id', 'user-1', '2', 'user@example.test', lockedUntil],
    );
  });

  it('rejects and consumes a valid proof when its original lock is stale', async () => {
    const lockedUntil = new Date(now + 240_000).toISOString();
    store.issueToken(tokenChallenge({
      id: 'token_stale_unlock',
      purpose: 'account-unlock',
      target: 'lockout-1',
      data: { lockoutId: 'lockout-1', lockedUntil },
      credentialVersion: '2',
      expiresAt: now + 300_000,
      proofDigest: cryptography.digest('stale-unlock-proof'),
    }));
    verify = new ChallengeVerificationService(
      { claim: jest.fn() } as never,
      store,
      cryptography,
      { query: jest.fn().mockResolvedValue([]) } as never,
      { deviceDigest: jest.fn() } as never,
    );

    await expect(verify.execute({
      appId: 'app-id',
      purpose: 'account-unlock',
      challengeId: 'token_stale_unlock',
      proof: 'stale-unlock-proof',
    })).rejects.toBeInstanceOf(ConflictException);
    await expect(verify.execute({
      appId: 'app-id',
      purpose: 'account-unlock',
      challengeId: 'token_stale_unlock',
      proof: 'stale-unlock-proof',
    })).rejects.toBeInstanceOf(BadRequestException);
  });
});
