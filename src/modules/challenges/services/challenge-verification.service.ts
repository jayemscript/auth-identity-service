import { BadRequestException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ChallengeOtpRepository } from '../repositories/challenge-otp.repository';
import type { ChallengePurpose } from '../challenge.types';
import { actionTokenExpiresAt } from '../challenge-rules';
import { ChallengeCryptographyService } from './challenge-cryptography.service';
import { ChallengeStoreService } from './challenge-store.service';

const INVALID_PROOF = {
  code: 'CHALLENGE_INVALID',
  message: 'The challenge proof is invalid or expired. Request a new challenge.',
};

@Injectable()
export class ChallengeVerificationService {
  constructor(
    private readonly otpChallenges: ChallengeOtpRepository,
    private readonly store: ChallengeStoreService,
    private readonly cryptography: ChallengeCryptographyService,
  ) {}

  async execute(input: {
    appId: string;
    purpose: ChallengePurpose;
    challengeId: string;
    proof: string;
    sessionId?: string;
  }): Promise<{ actionToken: string; expiresAt: string }> {
    try {
      return await this.verify(input);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Challenge verification is temporarily unavailable. If the result is uncertain, request a new challenge.',
      );
    }
  }

  private async verify(input: {
    appId: string;
    purpose: ChallengePurpose;
    challengeId: string;
    proof: string;
    sessionId?: string;
  }): Promise<{ actionToken: string; expiresAt: string }> {
    const now = Date.now();
    const proofDigest = this.cryptography.digest(input.proof);
    const verified = input.challengeId.startsWith('otp_')
      ? await this.otpChallenges.claim({
        challengeId: input.challengeId,
        appId: input.appId,
        purpose: input.purpose,
        proofDigest,
          sessionId: input.sessionId,
        now: new Date(now),
      })
      : input.challengeId.startsWith('token_')
        ? this.store.verifyToken({
          id: input.challengeId,
          appId: input.appId,
          purpose: input.purpose,
          digest: proofDigest,
          sessionId: input.sessionId,
          now,
        })
        : undefined;
    if (!verified || verified.operation.decoy) throw new BadRequestException(INVALID_PROOF);

    const actionToken = this.cryptography.newActionToken();
    const expiresAt = actionTokenExpiresAt(now, verified.expiresAt);
    try {
      this.store.saveAction({
        id: input.challengeId,
        digest: this.cryptography.digest(actionToken),
        operation: verified.operation,
        expiresAt,
      });
    } catch (error) {
      // Proof is already consumed. Caller must request a new challenge.
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('Challenge token storage is unavailable. Request a new challenge.');
    }
    return { actionToken, expiresAt: new Date(expiresAt).toISOString() };
  }
}
