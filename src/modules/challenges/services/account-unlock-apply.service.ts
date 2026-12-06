import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditLogService } from '../../security';
import { ActionTokenClaimService } from './action-token-claim.service';
import { assertCredentialVersion, unwrapQueryRows, withMutationFallback } from './challenge-mutation.util';

@Injectable()
export class AccountUnlockApplyService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly tokenClaim: ActionTokenClaimService,
    private readonly auditLog: AuditLogService,
  ) {}

  async execute(input: {
    appId: string;
    challengeId: string;
    actionToken: string;
  }): Promise<{ userId: string; appId: string; lockedUntil: Date; unlockedAt: Date }> {
    const claim = await this.tokenClaim.execute({
      appId: input.appId,
      purpose: 'account-unlock',
      challengeId: input.challengeId,
      actionToken: input.actionToken,
    });
    const userId = claim.userId;
    const lockoutId = claim.data.lockoutId;
    const expectedLockedUntil = claim.data.lockedUntil;
    if (typeof userId !== 'string' || typeof lockoutId !== 'string' ||
      typeof expectedLockedUntil !== 'string' || claim.target !== lockoutId)
      throw new BadRequestException('The challenge action token is invalid for this account lock.');

    return withMutationFallback(() => this.dataSource.transaction(async (tx) => {
      const [current] = await tx.query(
        `SELECT users.id, users.email::text AS email, users.credential_version,
                lockout.id AS lockout_id, lockout.locked_until
         FROM security.account_lockouts lockout
         JOIN identity.users users ON users.id = lockout.user_id
           AND users.application_id = lockout.application_id
         JOIN identity.user_configs config ON config.user_id = users.id
           AND config.status = 'active'
           AND (NOT config.is_banned OR config.ban_expires_at <= now())
         WHERE lockout.id = $1 AND lockout.application_id = $2
           AND lockout.user_id = $3 AND lockout.unlocked_at IS NULL
           AND lockout.deleted_at IS NULL AND lockout.locked_until > clock_timestamp()
           AND date_trunc('milliseconds', lockout.locked_until) = $6::timestamptz
           AND users.deleted_at IS NULL AND users.email_verified_at IS NOT NULL
           AND users.credential_version = $4
           AND lower(users.email::text) = lower($5)
         FOR UPDATE OF lockout, users, config`,
        [lockoutId, input.appId, userId, claim.credentialVersion, claim.recipientEmail, expectedLockedUntil],
      );
      if (!current || new Date(current.locked_until).toISOString() !== expectedLockedUntil)
        throw new ConflictException('The account lock changed. Retry sign-in or request a new unlock challenge.');
      assertCredentialVersion(current, claim.credentialVersion);

      const [unlocked] = unwrapQueryRows<{ id: string; unlocked_at: Date }>(await tx.query(
        `UPDATE security.account_lockouts
         SET unlocked_at = now()
         WHERE id = $1 AND application_id = $2 AND user_id = $3
           AND unlocked_at IS NULL AND deleted_at IS NULL AND locked_until > clock_timestamp()
           AND date_trunc('milliseconds', locked_until) = $4::timestamptz
         RETURNING id, unlocked_at`,
        [lockoutId, input.appId, userId, expectedLockedUntil],
      ));
      if (!unlocked)
        throw new ConflictException('The account lock changed. Retry sign-in or request a new unlock challenge.');

      await this.auditLog.execute(tx, {
        applicationId: input.appId,
        actorUserId: userId,
        targetUserId: userId,
        action: 'user.account_lockout.unlocked',
        changes: { lockoutId: unlocked.id, source: 'challenge' },
      });
      return {
        userId,
        appId: input.appId,
        lockedUntil: new Date(current.locked_until),
        unlockedAt: unlocked.unlocked_at,
      };
    }));
  }
}
