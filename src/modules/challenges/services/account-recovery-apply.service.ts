import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { hashPassword, verifyPasswordHash } from '../../../auth/password-hashing';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { ActionTokenClaimService } from './action-token-claim.service';
import { assertCredentialVersion, revokeUserSessions, withMutationFallback } from './challenge-mutation.util';
import { resolveRecoveryMode } from '../challenge-rules';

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
    email: string;
    newPassword?: string;
    currentPassword?: string;
  }): Promise<{ userId: string; appId: string; restoredAt: Date; identityRestored: boolean }> {
    const claim = await this.tokenClaim.execute({
      appId: input.appId,
      purpose: 'account-recovery',
      challengeId: input.challengeId,
      actionToken: input.actionToken,
    });
    const email = input.email.trim().toLowerCase();
    const userId = claim.userId;
    const grantId = claim.grantId;
    if (!userId || !grantId || claim.data.email !== email ||
      claim.target !== `${userId}:${grantId}`)
      throw new BadRequestException('The challenge action token is invalid for this account.');
    const identityRestored = claim.data.restoreDeletedIdentity === true;
    if (identityRestored) {
      if (!input.newPassword || input.currentPassword)
        throw new BadRequestException('A newPassword is required to restore this identity.');
    } else if (!input.currentPassword || input.newPassword) {
      throw new BadRequestException('The currentPassword is required to restore this app grant.');
    }
    let newPasswordHash: string | undefined;
    if (identityRestored) {
      try { newPasswordHash = await hashPassword(input.newPassword!); }
      catch { throw new ServiceUnavailableException('The password service is temporarily unavailable.'); }
    }

    return withMutationFallback(() => this.dataSource.transaction(async (tx) => {
      const [user] = await tx.query(
        `SELECT id, email::text AS email, deleted_at, deletion_reason,
                credential_version FROM identity.users WHERE id = $1 FOR UPDATE`,
        [userId],
      );
      if (!user || String(user.email).toLowerCase() !== email)
        throw new ConflictException('The account state changed. Request a fresh challenge.');
      assertCredentialVersion(user, claim.credentialVersion);
      if (identityRestored) {
        if (!user.deleted_at || user.deletion_reason !== 'user_requested')
          throw new ConflictException('This account is not eligible for self-service recovery.');
      } else if (user.deleted_at || user.deletion_reason !== null) {
        throw new ConflictException('The account is not available for app-grant recovery.');
      }
      const [grant] = await tx.query(
        `SELECT id, status, revocation_reason FROM identity.user_application_access
         WHERE id = $1 AND user_id = $2 AND application_id = $3
         FOR UPDATE`,
        [grantId, userId, input.appId],
      );
      const recoveryMode = grant ? resolveRecoveryMode({
        deletedAt: user.deleted_at ?? null,
        deletionReason: user.deletion_reason ?? null,
        grantStatus: grant.status,
        revocationReason: grant.revocation_reason ?? null,
      }) : undefined;
      if (!grant || recoveryMode !== (identityRestored ? 'identity' : 'app-grant'))
        throw new ConflictException('This app grant is not eligible for recovery.');

      if (identityRestored) {
        const [account] = await tx.query(
          `UPDATE identity.accounts SET password_hash = $1, updated_at = now()
           WHERE user_id = $2 AND provider_id = 'credential' RETURNING id`,
          [newPasswordHash, userId],
        );
        if (!account)
          await tx.query(
            `INSERT INTO identity.accounts
               (id, account_id, provider_id, user_id, password_hash)
             VALUES ($1, $2, 'credential', $2, $3)`,
            [randomUUID(), userId, newPasswordHash],
          );
        await tx.query(
          `UPDATE identity.users SET deleted_at = NULL, deletion_reason = NULL,
             email_verified = true, email_verified_at = COALESCE(email_verified_at, now()),
             credential_version = credential_version + 1, updated_at = now()
           WHERE id = $1`,
          [userId],
        );
      } else {
        const [account] = await tx.query(
          `SELECT password_hash FROM identity.accounts
          WHERE user_id = $1 AND provider_id = 'credential' FOR UPDATE`,
          [userId],
        );
        let passwordMatches = false;
        try {
          passwordMatches = !!account?.password_hash &&
            await verifyPasswordHash(account.password_hash, input.currentPassword!);
        } catch {
          throw new ServiceUnavailableException('The password service is temporarily unavailable.');
        }
        if (!passwordMatches)
          throw new BadRequestException('The current password is invalid.');
      }

      const [restoredGrant] = await tx.query(
        `UPDATE identity.user_application_access
         SET status = 'active', revoked_at = NULL, revocation_reason = NULL,
             email_verified_at = now()
         WHERE id = $1 AND user_id = $2 AND application_id = $3
         RETURNING id, application_id`,
        [grantId, userId, input.appId],
      );
      if (!restoredGrant) throw new ConflictException('The app grant could not be restored.');
      if (identityRestored)
        await revokeUserSessions(tx, {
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
        action: identityRestored ? 'user.restored' : 'user.app_access.restored',
        changes: { source: 'challenge', identityRestored },
      });
      await this.publishEvent.execute(tx, {
        applicationId: input.appId,
        eventType: 'user.app_access.granted',
        aggregateType: 'user',
        aggregateId: userId,
        payload: { userId, source: 'account_recovery' },
      });
      if (identityRestored)
        await this.publishEvent.execute(tx, {
          applicationId: input.appId,
          eventType: 'user.restored',
          aggregateType: 'user',
          aggregateId: userId,
          payload: { userId, source: 'challenge' },
        });
      return {
        userId,
        appId: restoredGrant.application_id,
        restoredAt: new Date(),
        identityRestored,
      };
    }));
  }
}
