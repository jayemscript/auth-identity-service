import { BadRequestException } from '@nestjs/common';
import { ChallengeIssueService } from '../../../src/modules/challenges/services/challenge-issue.service';
import { ChallengeStoreService } from '../../../src/modules/challenges/services/challenge-store.service';
import { ChallengeCryptographyService } from '../../../src/modules/challenges/services/challenge-cryptography.service';
import { ChallengeVerificationService } from '../../../src/modules/challenges/services/challenge-verification.service';

describe('invitation challenge', () => {
  const now = 2_000_000;
  let currentTime: number;
  let store: ChallengeStoreService;
  let cryptography: ChallengeCryptographyService;
  let issue: ChallengeIssueService;
  let verify: ChallengeVerificationService;

  beforeEach(() => {
    currentTime = now;
    jest.spyOn(Date, 'now').mockImplementation(() => currentTime);
    store = new ChallengeStoreService();
    cryptography = new ChallengeCryptographyService({
      get: () => 'test-challenge-secret-which-is-long-enough',
    } as never);
    issue = new ChallengeIssueService(
      { query: jest.fn() } as never,
      { replace: jest.fn(), invalidate: jest.fn() } as never,
      cryptography,
      store,
      { consume: jest.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 60 }) } as never,
      {} as never,
    );
    verify = new ChallengeVerificationService(
      { claim: jest.fn() } as never,
      store,
      cryptography,
      { query: jest.fn() } as never,
      {} as never,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  async function issueInvitation(input: {
    appId?: string;
    invitationId: string;
    email?: string;
  }) {
    return issue.execute({
      purpose: 'invitation',
      appId: input.appId ?? 'app-a',
      appSlug: 'app-a',
      body: {
        invitationId: input.invitationId,
        email: input.email ?? ' Sam@Example.com ',
      },
    });
  }

  async function verifyInvitation(input: {
    appId?: string;
    invitationId: string;
    challengeId: string;
    proof: string;
  }) {
    return verify.execute({
      purpose: 'invitation',
      appId: input.appId ?? 'app-a',
      invitationId: input.invitationId,
      challengeId: input.challengeId,
      proof: input.proof,
    });
  }

  it('issues a 15-minute token bound to the app, invitation ID, and normalized email', async () => {
    const challenge = await issueInvitation({ invitationId: 'invite_01' });

    expect(challenge.method).toBe('token');
    expect(Date.parse(challenge.expiresAt)).toBe(now + 15 * 60_000);
    expect(challenge.proof).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(challenge.recipientEmail).toBe('sam@example.com');
    expect(store.findProofOperation({
      id: challenge.challengeId,
      appId: 'app-a',
      purpose: 'invitation',
    })).toMatchObject({
      target: 'invite_01',
      recipientEmail: 'sam@example.com',
      userId: null,
    });
  });

  it('returns a direct verification result and consumes the proof once', async () => {
    const challenge = await issueInvitation({ invitationId: 'invite_01' });

    await expect(verifyInvitation({
      invitationId: 'invite_01',
      challengeId: challenge.challengeId,
      proof: challenge.proof!,
    })).resolves.toEqual({
      invitationId: 'invite_01',
      recipientEmail: 'sam@example.com',
      verifiedAt: new Date(now).toISOString(),
    });
    await expect(verifyInvitation({
      invitationId: 'invite_01',
      challengeId: challenge.challengeId,
      proof: challenge.proof!,
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a wrong app or invitation ID without consuming the intended proof', async () => {
    const challenge = await issueInvitation({ invitationId: 'invite_01' });

    await expect(verifyInvitation({
      appId: 'app-b',
      invitationId: 'invite_01',
      challengeId: challenge.challengeId,
      proof: challenge.proof!,
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(verifyInvitation({
      invitationId: 'invite_02',
      challengeId: challenge.challengeId,
      proof: challenge.proof!,
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(verifyInvitation({
      invitationId: 'invite_01',
      challengeId: challenge.challengeId,
      proof: challenge.proof!,
    })).resolves.toHaveProperty('recipientEmail', 'sam@example.com');
  });

  it('expires after 15 minutes', async () => {
    const challenge = await issueInvitation({ invitationId: 'invite_01' });
    currentTime += 15 * 60_000;

    await expect(verifyInvitation({
      invitationId: 'invite_01',
      challengeId: challenge.challengeId,
      proof: challenge.proof!,
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('removes a proof after five incorrect attempts', async () => {
    const challenge = await issueInvitation({ invitationId: 'invite_01' });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(verifyInvitation({
        invitationId: 'invite_01',
        challengeId: challenge.challengeId,
        proof: 'wrong-proof',
      })).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(verifyInvitation({
      invitationId: 'invite_01',
      challengeId: challenge.challengeId,
      proof: challenge.proof!,
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('allows only one of two concurrent verifications to consume the proof', async () => {
    const challenge = await issueInvitation({ invitationId: 'invite_01' });
    const results = await Promise.allSettled([
      verifyInvitation({ invitationId: 'invite_01', challengeId: challenge.challengeId, proof: challenge.proof! }),
      verifyInvitation({ invitationId: 'invite_01', challengeId: challenge.challengeId, proof: challenge.proof! }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
  });

  it('keeps separate invitation IDs independent for the same email and app', async () => {
    const first = await issueInvitation({ invitationId: 'invite_01' });
    const second = await issueInvitation({ invitationId: 'invite_02' });

    await expect(verifyInvitation({
      invitationId: 'invite_01',
      challengeId: first.challengeId,
      proof: first.proof!,
    })).resolves.toHaveProperty('invitationId', 'invite_01');
    await expect(verifyInvitation({
      invitationId: 'invite_02',
      challengeId: second.challengeId,
      proof: second.proof!,
    })).resolves.toHaveProperty('invitationId', 'invite_02');
  });

  it('keeps an invitation in another app isolated when the invitation IDs match', async () => {
    const firstApp = await issueInvitation({ appId: 'app-a', invitationId: 'invite_shared' });
    const secondApp = await issueInvitation({ appId: 'app-b', invitationId: 'invite_shared' });

    await expect(verifyInvitation({
      appId: 'app-a',
      invitationId: 'invite_shared',
      challengeId: firstApp.challengeId,
      proof: firstApp.proof!,
    })).resolves.toHaveProperty('recipientEmail', 'sam@example.com');
    await expect(verifyInvitation({
      appId: 'app-b',
      invitationId: 'invite_shared',
      challengeId: secondApp.challengeId,
      proof: secondApp.proof!,
    })).resolves.toHaveProperty('recipientEmail', 'sam@example.com');
  });

  it('reissuing invalidates only the previous proof for that app and invitation ID', async () => {
    const firstAttempt = await issueInvitation({ invitationId: 'invite_01' });
    const independent = await issueInvitation({ invitationId: 'invite_02' });
    const replacement = await issueInvitation({ invitationId: 'invite_01' });

    await expect(verifyInvitation({
      invitationId: 'invite_01',
      challengeId: firstAttempt.challengeId,
      proof: firstAttempt.proof!,
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(verifyInvitation({
      invitationId: 'invite_02',
      challengeId: independent.challengeId,
      proof: independent.proof!,
    })).resolves.toHaveProperty('invitationId', 'invite_02');
    await expect(verifyInvitation({
      invitationId: 'invite_01',
      challengeId: replacement.challengeId,
      proof: replacement.proof!,
    })).resolves.toHaveProperty('invitationId', 'invite_01');
  });
});
