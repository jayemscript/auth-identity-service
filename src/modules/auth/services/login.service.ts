import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PasswordCredentialService } from './password-credential.service';
import { MfaRequiredResult, SessionFinalizerService } from './session-finalizer.service';
import type { FinalizedSession } from './session-finalizer.service';

export type LoginExecutionResult = FinalizedSession | MfaRequiredResult;

@Injectable()
export class LoginService {
  constructor(
    private readonly passwordCredentials: PasswordCredentialService,
    private readonly sessionFinalizer: SessionFinalizerService,
  ) {}

  async execute(input: {
    identifier: string;
    password: string;
    appId: string;
    ipAddress?: string;
    deviceId?: string;
  }): Promise<LoginExecutionResult> {
    const credential = await this.passwordCredentials.execute(input);
    const session = await this.sessionFinalizer.execute({
      appId: credential.appId,
      appSlug: credential.appSlug,
      userId: credential.userId,
      credentialVersion: credential.credentialVersion,
      expectedLoginContact: credential.loginContact,
      identifierHash: credential.identifierHash,
      ipAddress: credential.ipAddress,
      deviceId: credential.deviceId,
      recordPasswordSuccess: true,
      includeEmailVerificationDetails: true,
    });
    if (!session) throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');
    return session;
  }
}
