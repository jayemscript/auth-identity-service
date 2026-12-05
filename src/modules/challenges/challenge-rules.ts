export type RecoveryMode = 'identity' | 'app-grant';

export function resolveRecoveryMode(input: {
  deletedAt: Date | string | null;
  deletionReason: string | null;
  grantStatus: string;
  revocationReason: string | null;
}): RecoveryMode | undefined {
  if (input.grantStatus !== 'revoked' || input.revocationReason !== 'account_deleted')
    return undefined;
  if (input.deletedAt)
    return input.deletionReason === 'user_requested' ? 'identity' : undefined;
  if (input.deletionReason === null) return 'app-grant';
  return undefined;
}

export function actionTokenExpiresAt(
  now: number,
  challengeExpiresAt: number,
  maxLifetimeMs = 5 * 60_000,
): number {
  return Math.min(challengeExpiresAt, now + maxLifetimeMs);
}

export function isCredentialVersionCurrent(
  currentVersion: string | number,
  challengeVersion: string | null,
): boolean {
  return challengeVersion !== null && String(currentVersion) === challengeVersion;
}
