import type { ChallengeOperation, TokenChallenge } from '../../../src/modules/challenges/challenge.types';

export function challengeOperation(
  overrides: Partial<ChallengeOperation> = {},
): ChallengeOperation {
  return {
    purpose: 'email-verification',
    appId: 'app-id',
    userId: 'user-1',
    grantId: 'grant-1',
    recipientEmail: 'user@example.test',
    credentialVersion: '0',
    sessionId: null,
    target: 'user-1',
    data: {},
    decoy: false,
    ...overrides,
  };
}

export function tokenChallenge(
  overrides: Partial<TokenChallenge> = {},
): TokenChallenge {
  return {
    ...challengeOperation(),
    id: 'token_challenge-1',
    expiresAt: 1_000_000,
    proofDigest: 'a'.repeat(64),
    attempts: 0,
    maxAttempts: 5,
    ...overrides,
  };
}
