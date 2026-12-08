import { ServiceUnavailableException } from '@nestjs/common';
import { ChallengeStoreService } from '../../../src/modules/challenges/services/challenge-store.service';
import { challengeOperation, tokenChallenge } from './challenge-test-fixtures';

describe('ChallengeStoreService', () => {
  let store: ChallengeStoreService;

  beforeEach(() => { store = new ChallengeStoreService(); });

  it('consumes an in-memory token proof once and binds it to app and purpose', () => {
    store.issueToken(tokenChallenge({ expiresAt: 5_000, proofDigest: 'a'.repeat(64) }));
    expect(store.verifyToken({
      id: 'token_challenge-1', appId: 'another-app', purpose: 'email-verification',
      digest: 'a'.repeat(64), now: 1_000,
    })).toBeUndefined();
    expect(store.verifyToken({
      id: 'token_challenge-1', appId: 'app-id', purpose: 'password-reset',
      digest: 'a'.repeat(64), now: 1_000,
    })).toBeUndefined();
    expect(store.verifyToken({
      id: 'token_challenge-1', appId: 'app-id', purpose: 'email-verification',
      digest: 'a'.repeat(64), now: 1_000,
    })).toMatchObject({ operation: { userId: 'user-1' }, expiresAt: 5_000 });
    expect(store.verifyToken({
      id: 'token_challenge-1', appId: 'app-id', purpose: 'email-verification',
      digest: 'a'.repeat(64), now: 1_000,
    })).toBeUndefined();
  });

  it('counts wrong proof attempts and removes the proof after the cap', () => {
    store.issueToken(tokenChallenge({ expiresAt: 5_000, maxAttempts: 2 }));
    expect(store.verifyToken({
      id: 'token_challenge-1', appId: 'app-id', purpose: 'email-verification',
      digest: 'b'.repeat(64), now: 1_000,
    })).toBeUndefined();
    expect(store.verifyToken({
      id: 'token_challenge-1', appId: 'app-id', purpose: 'email-verification',
      digest: 'b'.repeat(64), now: 1_000,
    })).toBeUndefined();
    expect(store.verifyToken({
      id: 'token_challenge-1', appId: 'app-id', purpose: 'email-verification',
      digest: 'a'.repeat(64), now: 1_000,
    })).toBeUndefined();
  });

  it('rejects expired proofs and binds one-use action tokens to the original session', () => {
    store.issueToken(tokenChallenge({
      expiresAt: 500,
      proofDigest: 'a'.repeat(64),
      sessionId: 'session-1',
      purpose: 'email-change',
    }));
    expect(store.verifyToken({
      id: 'token_challenge-1', appId: 'app-id', purpose: 'email-change',
      digest: 'a'.repeat(64), now: 501,
    })).toBeUndefined();

    store.saveAction({
      id: 'token_challenge-2',
      digest: 'c'.repeat(64),
      operation: challengeOperation({ purpose: 'email-change', sessionId: 'session-1' }),
      expiresAt: 5_000,
    });
    expect(store.claimAction({
      id: 'token_challenge-2', appId: 'app-id', purpose: 'email-change',
      digest: 'c'.repeat(64), sessionId: 'other-session', now: 1_000,
    })).toBeUndefined();
    expect(store.claimAction({
      id: 'token_challenge-2', appId: 'app-id', purpose: 'email-change',
      digest: 'c'.repeat(64), sessionId: 'session-1', now: 1_000,
    })).toMatchObject({ sessionId: 'session-1' });
    expect(store.claimAction({
      id: 'token_challenge-2', appId: 'app-id', purpose: 'email-change',
      digest: 'c'.repeat(64), sessionId: 'session-1', now: 1_000,
    })).toBeUndefined();
  });

  it('reissue removes a previous proof and action token for the same app purpose and user', () => {
    store.issueToken(tokenChallenge({ expiresAt: 5_000 }));
    store.saveAction({
      id: 'token_action-1', digest: 'c'.repeat(64),
      operation: challengeOperation(), expiresAt: 5_000,
    });
    store.invalidate('app-id', 'email-verification', 'user-1');
    expect(store.verifyToken({
      id: 'token_challenge-1', appId: 'app-id', purpose: 'email-verification',
      digest: 'a'.repeat(64), now: 1_000,
    })).toBeUndefined();
    expect(store.claimAction({
      id: 'token_action-1', appId: 'app-id', purpose: 'email-verification',
      digest: 'c'.repeat(64), now: 1_000,
    })).toBeUndefined();
  });

  it('bounds the number of live process-memory proofs', () => {
    const expiresAt = Date.now() + 900_000;
    for (let index = 0; index < 10_000; index += 1) {
      store.issueToken(tokenChallenge({
        id: `token_${index}`,
        userId: `user-${index}`,
        expiresAt,
      }));
    }
    expect(() => store.issueToken(tokenChallenge({
      id: 'token_over-capacity',
      userId: 'user-over-capacity',
      expiresAt,
    }))).toThrow(ServiceUnavailableException);
  });
});
