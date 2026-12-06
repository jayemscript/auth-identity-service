import { Injectable } from '@nestjs/common';
import type { AuthTokenPairResponseDto } from '../dtos';
import { PasswordCredentialService } from './password-credential.service';
import { SessionFinalizerService } from './session-finalizer.service';

export interface LoginExecutionResult extends AuthTokenPairResponseDto {
  userName: string;
}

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
      expectedEmail: credential.email,
      identifierHash: credential.identifierHash,
      ipAddress: credential.ipAddress,
      deviceId: credential.deviceId,
      recordPasswordSuccess: true,
    });
    // Regular password login never asks the session finalizer to defer for device proof.
    return session!;
  }
}
