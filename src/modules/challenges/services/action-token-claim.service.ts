import { BadRequestException, Injectable } from '@nestjs/common';
import { ChallengeCryptographyService } from './challenge-cryptography.service';
import { ChallengeStoreService } from './challenge-store.service';
import type { ActionTokenClaim, ChallengePurpose } from '../challenge.types';

@Injectable()
export class ActionTokenClaimService {
  constructor(
    private readonly store: ChallengeStoreService,
    private readonly cryptography: ChallengeCryptographyService,
  ) {}

  execute(input: {
    appId: string;
    purpose: ChallengePurpose;
    challengeId: string;
    actionToken: string;
    sessionId?: string;
  }): ActionTokenClaim {
    const claim = this.store.claimAction({
      id: input.challengeId,
      appId: input.appId,
      purpose: input.purpose,
      digest: this.cryptography.digest(input.actionToken),
      sessionId: input.sessionId,
      now: Date.now(),
    });
    if (!claim || claim.decoy)
      throw new BadRequestException({
        code: 'CHALLENGE_INVALID',
        message: 'The challenge action token is invalid, expired, or already used.',
      });
    return claim;
  }
}
