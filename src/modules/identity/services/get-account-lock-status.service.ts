import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { unwrapQueryRows } from '../../../common/database';
import type { AccountLockStatusDto } from '../dtos/account-lock-status.dto';

type AccountLockStatusRow = {
  locked_until: Date | string | null;
};

@Injectable()
export class GetAccountLockStatusService {
  constructor(private readonly dataSource: DataSource) {}

  async execute(userId: string, applicationId: string): Promise<AccountLockStatusDto> {
    const [account] = unwrapQueryRows<AccountLockStatusRow>(await this.dataSource.query(
      `SELECT active_lock.locked_until
       FROM identity.users account
       LEFT JOIN LATERAL (
         SELECT lockout.locked_until
         FROM security.account_lockouts lockout
         WHERE lockout.application_id = account.application_id
           AND lockout.user_id = account.id
           AND lockout.locked_until > clock_timestamp()
           AND lockout.unlocked_at IS NULL
           AND lockout.deleted_at IS NULL
         ORDER BY lockout.locked_until DESC, lockout.created_at DESC, lockout.id DESC
         LIMIT 1
       ) active_lock ON true
       WHERE account.id = $1
         AND account.application_id = $2
         AND account.deleted_at IS NULL
       LIMIT 1`,
      [userId, applicationId],
    ));

    if (!account)
      throw new NotFoundException('No active account was found in this app.');

    if (!account.locked_until)
      return { locked: false, lockedUntil: null };

    return {
      locked: true,
      lockedUntil: new Date(account.locked_until).toISOString(),
    };
  }
}
