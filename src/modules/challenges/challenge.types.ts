export const CHALLENGE_PURPOSES = [
  'email-verification',
  'password-reset',
  'email-change',
  'username-change',
  'account-deletion',
  'account-recovery',
  'account-unlock',
  'invitation',
  'passwordless-login',
  'device-verification',
  'totp-recovery',
] as const;

export type ChallengePurpose = (typeof CHALLENGE_PURPOSES)[number];
export type ChallengeMethod = 'otp' | 'token';

export interface ChallengeOperation {
  purpose: ChallengePurpose;
  appId: string;
  userId: string | null;
  recipientEmail: string;
  credentialVersion: string | null;
  sessionId: string | null;
  target: string | null;
  data: Record<string, unknown>;
  decoy: boolean;
}

export interface TokenChallenge extends ChallengeOperation {
  id: string;
  expiresAt: number;
  proofDigest: string;
  attempts: number;
  maxAttempts: number;
}

export interface IssuedChallenge {
  challengeId: string;
  method: ChallengeMethod;
  expiresAt: string;
  proof: string | null;
  recipientEmail: string | null;
}

export interface ActionTokenClaim extends ChallengeOperation {
  expiresAt: number;
}

export interface VerifiedChallenge {
  operation: ChallengeOperation;
  expiresAt: number;
}
