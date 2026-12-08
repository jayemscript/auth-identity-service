import { BadRequestException, ConflictException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ChallengeOtpRepository } from '../repositories/challenge-otp.repository';
import type { ChallengeOperation, ChallengePurpose } from '../challenge.types';
import { actionTokenExpiresAt } from '../challenge-rules';
import { ChallengeCryptographyService } from './challenge-cryptography.service';
import { ChallengeStoreService } from './challenge-store.service';
import { UserDevicesService } from '../../security';

const INVALID_PROOF = {
  code: 'CHALLENGE_INVALID',
  message: 'The challenge proof is invalid or expired. Request a new challenge.',
};

export type ChallengeVerificationResult =
  | { actionToken: string; expiresAt: string; lockedUntil?: string }
  | { invitationId: string; recipientEmail: string; verifiedAt: string };

@Injectable()
export class ChallengeVerificationService {
  constructor(
    private readonly otpChallenges: ChallengeOtpRepository,
    private readonly store: ChallengeStoreService,
    private readonly cryptography: ChallengeCryptographyService,
    private readonly dataSource: DataSource,
    private readonly devices: UserDevicesService,
  ) {}

  async execute(input: {
    appId: string;
    purpose: ChallengePurpose;
    challengeId: string;
    proof: string;
    invitationId?: string;
    sessionId?: string;
    deviceId?: string;
    verifyDeviceBinding?: boolean;
  }): Promise<ChallengeVerificationResult> {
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
    invitationId?: string;
    sessionId?: string;
    deviceId?: string;
    verifyDeviceBinding?: boolean;
  }): Promise<ChallengeVerificationResult> {
    const now = Date.now();
    const invitationId = input.purpose === 'invitation'
      ? this.requiredInvitationId(input.invitationId)
      : undefined;
    const proofDigest = this.cryptography.digest(input.proof);
    const deviceBinding = input.verifyDeviceBinding
      ? await this.resolveDeviceBinding(input)
      : undefined;
    const verified = input.challengeId.startsWith('otp_')
      ? await this.otpChallenges.claim({
        challengeId: input.challengeId,
        appId: input.appId,
        purpose: input.purpose,
        proofDigest,
        sessionId: input.sessionId,
        deviceBinding,
        now: new Date(now),
      })
      : input.challengeId.startsWith('token_')
        ? this.store.verifyToken({
          id: input.challengeId,
          appId: input.appId,
          purpose: input.purpose,
          digest: proofDigest,
          target: invitationId,
          sessionId: input.sessionId,
          deviceBinding,
          now,
        })
        : undefined;
    if (!verified || verified.operation.decoy) throw new BadRequestException(INVALID_PROOF);

    if (input.purpose === 'invitation') {
      if (!verified.operation.target) throw new BadRequestException(INVALID_PROOF);
      return {
        invitationId: verified.operation.target,
        recipientEmail: verified.operation.recipientEmail,
        verifiedAt: new Date(now).toISOString(),
      };
    }

    const lockedUntil = verified.operation.purpose === 'account-unlock'
      ? await this.requireOriginalActiveLock(verified.operation)
      : undefined;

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
    return {
      actionToken,
      expiresAt: new Date(expiresAt).toISOString(),
      ...(lockedUntil ? { lockedUntil } : {}),
    };
  }

  private requiredInvitationId(value?: string): string {
    const invitationId = value?.trim();
    if (!invitationId || invitationId.length > 128 || !/^[A-Za-z0-9_][A-Za-z0-9._:-]*$/.test(invitationId))
      throw new BadRequestException('A valid invitationId is required.');
    return invitationId;
  }

  private async resolveDeviceBinding(input: {
    appId: string;
    purpose: ChallengePurpose;
    challengeId: string;
    deviceId?: string;
  }): Promise<{ deviceDigest: string | null } | undefined> {
    const operation = input.challengeId.startsWith('otp_')
      ? await this.otpChallenges.findOperation(input)
      : this.store.findProofOperation({ id: input.challengeId, appId: input.appId, purpose: input.purpose });
    if (!operation) return undefined;
    let deviceDigest: string | null = null;
    if (input.deviceId) {
      if (!operation.userId) return { deviceDigest: '' };
      try {
        deviceDigest = this.devices.deviceDigest({
          applicationId: input.appId,
          userId: operation.userId,
          deviceId: input.deviceId,
        });
      } catch (error) {
        if (error instanceof RangeError) throw new BadRequestException('The deviceId is invalid.');
        throw error;
      }
    }
    return { deviceDigest };
  }

  private async requireOriginalActiveLock(
    operation: ChallengeOperation,
  ): Promise<string> {
    const lockoutId = operation.data.lockoutId;
    const expectedLockedUntil = operation.data.lockedUntil;
    if (typeof lockoutId !== 'string' || typeof expectedLockedUntil !== 'string' ||
      operation.target !== lockoutId || !operation.userId || !operation.credentialVersion)
      throw new ConflictException('The account lock changed. Request a new unlock challenge.');

    const [row] = await this.dataSource.query(
      `SELECT lockout.locked_until
       FROM security.account_lockouts lockout
       JOIN identity.users user_row ON user_row.id = lockout.user_id
         AND user_row.application_id = lockout.application_id
       JOIN identity.user_configs config ON config.user_id = user_row.id
         AND config.status = 'active'
         AND (NOT config.is_banned OR config.ban_expires_at <= now())
       WHERE lockout.id = $1 AND lockout.application_id = $2
         AND lockout.user_id = $3 AND lockout.unlocked_at IS NULL
         AND lockout.deleted_at IS NULL AND lockout.locked_until > clock_timestamp()
         AND date_trunc('milliseconds', lockout.locked_until) = $6::timestamptz
         AND user_row.deleted_at IS NULL AND user_row.email_verified_at IS NOT NULL
         AND user_row.credential_version = $4
         AND lower(user_row.email::text) = lower($5)
       LIMIT 1`,
      [lockoutId, operation.appId, operation.userId, operation.credentialVersion, operation.recipientEmail, expectedLockedUntil],
    );
    if (!row || new Date(row.locked_until).toISOString() !== expectedLockedUntil)
      throw new ConflictException('The account lock changed. Request a new unlock challenge.');
    return expectedLockedUntil;
  }
}
