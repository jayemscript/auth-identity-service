import { SetMetadata } from '@nestjs/common';

export const APP_SCOPES = 'application-scopes';
export const APP_ANY_SCOPES = 'application-any-scopes';
export const APP_SCOPE_PARAM = 'application-scope-param';
export const APP_CREDENTIAL_ONLY = 'application-credential-only';

const PURPOSE_SCOPES: Readonly<Record<string, string>> = {
  'email-verification': 'users:verify-email',
  'password-reset': 'users:reset-password',
  'email-change': 'users:change-email',
  'username-change': 'users:change-username',
  'account-deletion': 'users:delete-account',
  'account-recovery': 'users:restore-account',
};

export const RequireAppScopes = (...scopes: string[]) =>
  SetMetadata(APP_SCOPES, scopes);

export const RequireAnyAppScopes = (...scopes: string[]) =>
  SetMetadata(APP_ANY_SCOPES, scopes);

export const RequireAppScopeFromParam = (param: 'purpose') =>
  SetMetadata(APP_SCOPE_PARAM, param);

export const RequireAppCredentialOnly = () =>
  SetMetadata(APP_CREDENTIAL_ONLY, true);

export function resolvePurposeScope(purpose: string): string | undefined {
  return PURPOSE_SCOPES[purpose];
}

export function hasRequiredScopes(
  assignedScopes: readonly string[],
  requiredScopes: readonly string[],
): boolean {
  return requiredScopes.every((scope) => assignedScopes.includes(scope));
}

export function hasAnyRequiredScope(
  assignedScopes: readonly string[],
  requiredScopes: readonly string[],
): boolean {
  return requiredScopes.some((scope) => assignedScopes.includes(scope));
}
