import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { hashPassword } from '../../../auth/password-hashing';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { ActionTokenClaimService } from './action-token-claim.service';
import { assertCredentialVersion, revokeUserSessions, unwrapQueryRows, withMutationFallback } from './challenge-mutation.util';
import { isSelfDeletedAccountRecoverable } from '../challenge-rules';

@Injectable()
export class AccountRecoveryApplyService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly tokenClaim: ActionTokenClaimService,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
  ) {}

  async execute(input: {
    appId: string;
    challengeId: string;
    actionToken: string;
    newPassword: string;
  }): Promise<{ userId: string; appId: string; deletedAt: Date; restoredAt: Date }> {
    const claim = await this.tokenClaim.execute({
      appId: input.appId,
      purpose: 'account-recovery',
      challengeId: input.challengeId,
      actionToken: input.actionToken,
    });
    const userId = claim.userId;
    const email = typeof claim.data.email === 'string' ? claim.data.email : '';
    if (!userId || !email || claim.target !== userId || claim.data.restoreDeletedIdentity !== true)
      throw new BadRequestException('The challenge action token is invalid for this account.');

    let newPasswordHash: string;
    try {
      newPasswordHash = await hashPassword(input.newPassword);
    } catch {
      throw new ServiceUnavailableException('The password service is temporarily unavailable.');
    }

    return withMutationFallback(() => this.dataSource.transaction(async (tx) => {
      const [user] = await tx.query(
        `SELECT id, application_id, email::text AS email, deleted_at, deletion_reason,
                credential_version
         FROM identity.users WHERE id = $1 AND application_id = $2 FOR UPDATE`,
        [userId, input.appId],
      );
      if (!user || String(user.email).toLowerCase() !== email.toLowerCase())
        throw new ConflictException('The account state changed. Request a fresh challenge.');
      assertCredentialVersion(user, claim.credentialVersion);
      if (!isSelfDeletedAccountRecoverable({
        deletedAt: user.deleted_at ?? null,
        deletionReason: user.deletion_reason ?? null,
      }))
        throw new ConflictException('This account is not eligible for self-service recovery.');
      const deletedAt = user.deleted_at instanceof Date
        ? user.deleted_at
        : new Date(user.deleted_at);

      const [account] = unwrapQueryRows<{ id: string }>(await tx.query(
        `UPDATE identity.accounts SET password_hash = $1, updated_at = now()
         WHERE user_id = $2 AND provider_id = 'credential' RETURNING id`,
        [newPasswordHash, userId],
      ));
      if (!account)
        throw new ConflictException('This account has no recoverable password credential.');

      await tx.query(
        `UPDATE identity.users SET deleted_at = NULL, deletion_reason = NULL,
           email_verified = true, email_verified_at = COALESCE(email_verified_at, now()),
           credential_version = credential_version + 1, updated_at = now()
         WHERE id = $1 AND application_id = $2`,
        [userId, input.appId],
      );
      await revokeUserSessions(tx, {
        applicationId: input.appId,
        userId,
        actorUserId: userId,
        reason: 'credential_changed',
        auditLog: this.auditLog,
        publishEvent: this.publishEvent,
      });
      await this.auditLog.execute(tx, {
        applicationId: input.appId,
        actorUserId: userId,
        targetUserId: userId,
        action: 'user.restored',
        changes: { source: 'challenge' },
      });
      await this.publishEvent.execute(tx, {
        applicationId: input.appId,
        eventType: 'user.restored',
        aggregateType: 'user',
        aggregateId: userId,
        payload: { userId, source: 'challenge' },
      });
      return { userId, appId: input.appId, deletedAt, restoredAt: new Date() };
    }));
  }
}
