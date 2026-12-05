import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { ActionTokenClaimService } from './action-token-claim.service';
import { assertCredentialVersion, unwrapQueryRows, withMutationFallback } from './challenge-mutation.util';

@Injectable()
export class EmailVerificationApplyService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly tokenClaim: ActionTokenClaimService,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
  ) {}

  async execute(input: {
    appId: string;
    userId: string;
    challengeId: string;
    actionToken: string;
  }): Promise<{ userId: string; appId: string; verifiedAt: Date }> {
    const claim = await this.tokenClaim.execute({
      appId: input.appId,
      purpose: 'email-verification',
      challengeId: input.challengeId,
      actionToken: input.actionToken,
    });
    if (claim.userId !== input.userId || claim.target !== input.userId)
      throw new BadRequestException('The challenge action token is invalid for this account.');

    return withMutationFallback(() => this.dataSource.transaction(async (tx) => {
      const [user] = await tx.query(
        `SELECT users.id, users.credential_version FROM identity.users users
         JOIN identity.user_configs config ON config.user_id = users.id
           AND config.status = 'active'
         WHERE users.id = $1 AND users.application_id = $2 AND users.deleted_at IS NULL
         FOR UPDATE OF users, config`,
        [claim.userId, input.appId],
      );
      if (!user) throw new ConflictException('The account is no longer active.');
      assertCredentialVersion(user, claim.credentialVersion);
      const [verified] = unwrapQueryRows<{ id: string; application_id: string; email_verified_at: Date }>(await tx.query(
        `UPDATE identity.users
         SET email_verified = true,
             email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
         WHERE id = $1 AND application_id = $2
         RETURNING id, application_id, email_verified_at`,
        [claim.userId, input.appId],
      ));
      if (!verified) throw new ConflictException('The account state changed. Request a fresh challenge.');
      await this.auditLog.execute(tx, {
        applicationId: input.appId,
        targetUserId: claim.userId!,
        action: 'user.email.verified',
        changes: { source: 'challenge' },
      });
      await this.publishEvent.execute(tx, {
        applicationId: input.appId,
        eventType: 'user.email.verified',
        aggregateType: 'user',
        aggregateId: claim.userId!,
        payload: { userId: claim.userId!, source: 'challenge' },
      });
      return {
        userId: verified.id,
        appId: verified.application_id,
        verifiedAt: verified.email_verified_at,
      };
    }));
  }
}
