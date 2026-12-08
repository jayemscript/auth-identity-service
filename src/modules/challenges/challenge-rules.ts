export function isSelfDeletedAccountRecoverable(input: {
  deletedAt: Date | string | null;
  deletionReason: string | null;
}): boolean {
  return Boolean(input.deletedAt) && input.deletionReason === 'user_requested';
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
