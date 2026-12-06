import { BadRequestException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ChallengeCryptographyService } from './challenge-cryptography.service';
import { ChallengeStoreService } from './challenge-store.service';
import type { ActionTokenClaim, ChallengePurpose } from '../challenge.types';
import { UserDevicesService } from '../../security';

@Injectable()
export class ActionTokenClaimService {
  constructor(
    private readonly store: ChallengeStoreService,
    private readonly cryptography: ChallengeCryptographyService,
    private readonly devices: UserDevicesService,
  ) {}

  execute(input: {
    appId: string;
    purpose: ChallengePurpose;
    challengeId: string;
    actionToken: string;
    sessionId?: string;
    deviceId?: string;
    verifyDeviceBinding?: boolean;
  }): ActionTokenClaim {
    try {
      return this.claim(input);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Challenge token storage is temporarily unavailable.');
    }
  }

  private claim(input: {
    appId: string;
    purpose: ChallengePurpose;
    challengeId: string;
    actionToken: string;
    sessionId?: string;
    deviceId?: string;
    verifyDeviceBinding?: boolean;
  }): ActionTokenClaim {
    let deviceBinding: { deviceDigest: string | null } | undefined;
    if (input.verifyDeviceBinding) {
      const operation = this.store.findActionOperation({
        id: input.challengeId,
        appId: input.appId,
        purpose: input.purpose,
      });
      if (!operation) throw this.invalidToken();
      let deviceDigest: string | null = null;
      if (input.deviceId) {
        if (!operation.userId) throw this.invalidToken();
        try {
          deviceDigest = this.devices.deviceDigest({
            applicationId: input.appId,
            userId: operation.userId,
            deviceId: input.deviceId,
          });
        } catch (error) {
          if (error instanceof RangeError)
            throw new BadRequestException('The deviceId is invalid.');
          throw error;
        }
      }
      deviceBinding = { deviceDigest };
    }
    const claim = this.store.claimAction({
      id: input.challengeId,
      appId: input.appId,
      purpose: input.purpose,
      digest: this.cryptography.digest(input.actionToken),
      sessionId: input.sessionId,
      deviceBinding,
      now: Date.now(),
    });
    if (!claim || claim.decoy) throw this.invalidToken();
    return claim;
  }

  private invalidToken(): BadRequestException {
    return new BadRequestException({
      code: 'CHALLENGE_INVALID',
      message: 'The challenge action token is invalid, expired, or already used.',
    });
  }
}
