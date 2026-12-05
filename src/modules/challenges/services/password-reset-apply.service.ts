import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { hashPassword } from '../../../auth/password-hashing';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { ActionTokenClaimService } from './action-token-claim.service';
import { assertCredentialVersion, revokeUserSessions, withMutationFallback } from './challenge-mutation.util';

@Injectable()
export class PasswordResetApplyService {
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
    sessionId?: string;
  }): Promise<{ userId: string; passwordChangedAt: Date }> {
    const claim = await this.tokenClaim.execute({
      appId: input.appId,
      purpose: 'password-reset',
      challengeId: input.challengeId,
      actionToken: input.actionToken,
      sessionId: input.sessionId,
    });
    const userId = claim.userId;
    const grantId = claim.grantId;
    const target = claim.target;
    if (!userId || !grantId || !target)
      throw new BadRequestException('The challenge action token is invalid for this operation.');
    let passwordHash: string;
    try { passwordHash = await hashPassword(input.newPassword); }
    catch { throw new ServiceUnavailableException('The password service is temporarily unavailable.'); }

    return withMutationFallback(() => this.dataSource.transaction(async (tx) => {
      const [user] = await tx.query(
        `SELECT users.id, users.email::text AS email, users.credential_version
         FROM identity.users users
         JOIN identity.user_configs config ON config.user_id = users.id
           AND config.status = 'active'
           AND (NOT config.is_banned OR config.ban_expires_at <= now())
         WHERE users.id = $1 AND users.deleted_at IS NULL
         FOR UPDATE OF users, config`,
        [userId],
      );
      if (!user || String(user.email).toLowerCase() !== target)
        throw new ConflictException('The account state changed. Request a fresh challenge.');
      assertCredentialVersion(user, claim.credentialVersion);
      if (claim.sessionId) {
        const [session] = await tx.query(
          `SELECT id FROM auth.sessions WHERE id = $1 AND user_id = $2 AND application_id = $3
             AND deleted_at IS NULL AND revoked_at IS NULL
             AND expires_at > now() AND hard_expires_at > now() FOR UPDATE`,
          [claim.sessionId, userId, input.appId],
        );
        if (!session)
          throw new ConflictException('The session used to request this reset is no longer active.');
      }
      const [grant] = await tx.query(
        `SELECT id FROM identity.user_application_access
         WHERE id = $1 AND user_id = $2 AND application_id = $3
           AND status = 'active' AND email_verified_at IS NOT NULL FOR UPDATE`,
        [grantId, userId, input.appId],
      );
      if (!grant) throw new ConflictException('The verified app grant is no longer active.');
      const [account] = await tx.query(
        `UPDATE identity.accounts SET password_hash = $1, updated_at = now()
         WHERE user_id = $2 AND provider_id = 'credential' RETURNING user_id`,
        [passwordHash, userId],
      );
      if (!account) throw new ConflictException('This account has no password credential to reset.');
      const [changed] = await tx.query(
        `UPDATE identity.users SET credential_version = credential_version + 1, updated_at = now()
         WHERE id = $1 RETURNING id, updated_at`,
        [userId],
      );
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
        action: 'user.password.changed',
        changes: { source: 'challenge' },
      });
      await this.publishEvent.execute(tx, {
        applicationId: input.appId,
        eventType: 'user.password.changed',
        aggregateType: 'user',
        aggregateId: userId,
        payload: { userId, source: 'challenge' },
      });
      return { userId: changed.id, passwordChangedAt: changed.updated_at };
    }));
  }
}
