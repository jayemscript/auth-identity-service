import { SetMetadata } from '@nestjs/common';

export const APP_CREDENTIAL_ONLY = 'application-credential-only';

export const RequireAppCredentialOnly = () =>
  SetMetadata(APP_CREDENTIAL_ONLY, true);
