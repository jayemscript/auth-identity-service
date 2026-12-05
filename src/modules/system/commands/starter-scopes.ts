export const BOOTSTRAP_STARTER_SCOPES = [
  'auth:login',
  'tokens:verify',
  'tokens:refresh',
  'sessions:read:self',
  'sessions:revoke:self',
  'app-access:check',
  'users:register',
  'users:verify-email',
  'users:reset-password',
  'users:change-email',
  'users:change-username',
  'users:delete-account',
  'users:restore-account',
] as const;

/** Return only missing starter scopes, without removing or duplicating assigned scopes. */
export function missingBootstrapScopes(
  existingScopes: readonly string[],
  desiredScopes: readonly string[] = BOOTSTRAP_STARTER_SCOPES,
): string[] {
  const existing = new Set(existingScopes);
  const added = new Set<string>();
  return desiredScopes.filter((scope) => {
    if (existing.has(scope) || added.has(scope)) return false;
    added.add(scope);
    return true;
  });
}
