import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { ActionTokenClaimService } from './action-token-claim.service';
import { assertCredentialVersion, assertRecentSessionRow, revokeUserSessions, unwrapQueryRows, withMutationFallback } from './challenge-mutation.util';

@Injectable()
export class EmailChangeApplyService {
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
    newEmail: string;
    userId: string;
    sessionId: string;
  }): Promise<{ userId: string; emailChangedAt: Date }> {
    const claim = await this.tokenClaim.execute({
      appId: input.appId,
      purpose: 'email-change',
      challengeId: input.challengeId,
      actionToken: input.actionToken,
      sessionId: input.sessionId,
    });
    const newEmail = input.newEmail.trim().toLowerCase();
    const userId = claim.userId;
    if (!userId || userId !== input.userId || claim.target !== newEmail || claim.data.newEmail !== newEmail)
      throw new BadRequestException('The challenge action token is invalid for this email address.');
    if (claim.credentialVersion === null || !claim.sessionId)
      throw new BadRequestException('The challenge action token is invalid for this operation.');

    return withMutationFallback(() => this.dataSource.transaction(async (tx) => {
      const [user] = await tx.query(
        `SELECT users.id, users.credential_version FROM identity.users users
         JOIN identity.user_configs config ON config.user_id = users.id
           AND config.status = 'active'
           AND (NOT config.is_banned OR config.ban_expires_at <= now())
         WHERE users.id = $1 AND users.application_id = $2
           AND users.deleted_at IS NULL AND users.email_verified_at IS NOT NULL
         FOR UPDATE OF users, config`,
        [userId, input.appId],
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
        [claim.sessionId, userId, input.appId],
      );
      assertRecentSessionRow(session);
      const [collision] = await tx.query(
        `SELECT id FROM identity.users
         WHERE application_id = $1 AND lower(email::text) = $2 AND id <> $3 FOR UPDATE`,
        [input.appId, newEmail, userId],
      );
      if (collision) throw new ConflictException('That email address is already in use.');
      const [changed] = unwrapQueryRows<{ id: string; updated_at: Date }>(await tx.query(
        `UPDATE identity.users SET email = $1, email_verified = true,
           email_verified_at = now(), credential_version = credential_version + 1,
           updated_at = now()
         WHERE id = $2 AND application_id = $3 RETURNING id, updated_at`,
        [newEmail, claim.userId, input.appId],
      ));
      if (!changed) throw new ConflictException('The account state changed. Request a fresh challenge.');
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
        action: 'user.email.changed',
        changes: { source: 'challenge', verified: true },
      });
      await this.publishEvent.execute(tx, {
        applicationId: input.appId,
        eventType: 'user.email.changed',
        aggregateType: 'user',
        aggregateId: userId,
        payload: { userId, source: 'challenge' },
      });
      return { userId: changed.id, emailChangedAt: changed.updated_at };
    }));
  }
}
