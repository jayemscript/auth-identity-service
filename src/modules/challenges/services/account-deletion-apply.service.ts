import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { ActionTokenClaimService } from './action-token-claim.service';
import { assertCredentialVersion, assertRecentSessionRow, revokeUserSessions, unwrapQueryRows, withMutationFallback } from './challenge-mutation.util';

@Injectable()
export class AccountDeletionApplyService {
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
    userId: string;
    sessionId: string;
  }): Promise<{ userId: string; deletedAt: Date }> {
    const claim = await this.tokenClaim.execute({
      appId: input.appId,
      purpose: 'account-deletion',
      challengeId: input.challengeId,
      actionToken: input.actionToken,
      sessionId: input.sessionId,
    });
    if (claim.userId !== input.userId || claim.target !== 'delete-account' || !claim.sessionId)
      throw new BadRequestException('The challenge action token is invalid for this account.');

    return withMutationFallback(() => this.dataSource.transaction(async (tx) => {
      const [user] = await tx.query(
        `SELECT users.id, users.credential_version FROM identity.users users
         JOIN identity.user_configs config ON config.user_id = users.id
           AND config.status = 'active'
           AND (NOT config.is_banned OR config.ban_expires_at <= now())
         WHERE users.id = $1 AND users.application_id = $2
           AND users.deleted_at IS NULL AND users.email_verified_at IS NOT NULL
         FOR UPDATE OF users, config`,
        [claim.userId, input.appId],
      );
      if (!user) throw new ConflictException('The account is no longer active.');
      assertCredentialVersion(user, claim.credentialVersion);
      const [session] = await tx.query(
        `SELECT session.id FROM auth.sessions session
         JOIN identity.user_configs config ON config.user_id = session.user_id
           AND config.status = 'active'
           AND (NOT config.is_banned OR config.ban_expires_at <= now())
         WHERE session.id = $1 AND session.user_id = $2 AND session.application_id = $3
           AND session.deleted_at IS NULL AND session.revoked_at IS NULL
           AND session.expires_at > now() AND session.hard_expires_at > now()
           AND session.created_at >= now() - interval '10 minutes' FOR UPDATE OF session, config`,
        [claim.sessionId, claim.userId, input.appId],
      );
      assertRecentSessionRow(session);
      const [deleted] = unwrapQueryRows<{ id: string; deleted_at: Date }>(await tx.query(
        `UPDATE identity.users SET deleted_at = now(), deletion_reason = 'user_requested',
           credential_version = credential_version + 1, updated_at = now()
         WHERE id = $1 AND application_id = $2 RETURNING id, deleted_at`,
        [claim.userId, input.appId],
      ));
      if (!deleted) throw new ConflictException('The account is no longer active.');
      await revokeUserSessions(tx, {
        applicationId: input.appId,
        userId: claim.userId!,
        actorUserId: claim.userId!,
        reason: 'account_deleted',
        auditLog: this.auditLog,
        publishEvent: this.publishEvent,
      });
      await this.auditLog.execute(tx, {
        applicationId: input.appId,
        actorUserId: claim.userId,
        targetUserId: claim.userId,
        action: 'user.deleted',
        changes: { source: 'challenge' },
      });
      await this.publishEvent.execute(tx, {
        applicationId: input.appId,
        eventType: 'user.deleted',
        aggregateType: 'user',
        aggregateId: claim.userId!,
        payload: { userId: claim.userId!, source: 'challenge' },
      });
      return { userId: deleted.id, deletedAt: deleted.deleted_at };
    }));
  }
}
