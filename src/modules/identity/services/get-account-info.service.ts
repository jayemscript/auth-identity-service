import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { unwrapQueryRows } from '../../../common/database';
import type { AccountInfoDto } from '../dtos/account-info.dto';

type AccountInfoRow = {
  user_id: string;
  name: string;
  username: string | null;
  email: string | null;
  login_phone_number: string | null;
  login_method: 'email' | 'phone';
  email_verified_at: Date | string | null;
  login_phone_verified_at: Date | string | null;
  status: string;
  created_at: Date | string;
};

function toIsoTimestamp(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

@Injectable()
export class GetAccountInfoService {
  constructor(private readonly dataSource: DataSource) {}

  async execute(userId: string, applicationId: string): Promise<AccountInfoDto> {
    const [account] = unwrapQueryRows<AccountInfoRow>(await this.dataSource.query(
      `SELECT account.id AS user_id,
              account.name,
              account.username::text AS username,
              account.email::text AS email,
              account.login_phone_number,
              account.login_method,
              account.email_verified_at,
              account.login_phone_verified_at,
              config.status,
              account.created_at
       FROM identity.users account
       JOIN identity.user_configs config ON config.user_id = account.id
       WHERE account.id = $1
         AND account.application_id = $2
         AND account.deleted_at IS NULL
       LIMIT 1`,
      [userId, applicationId],
    ));

    if (!account)
      throw new NotFoundException('No active account was found in this app.');

    const emailVerified = Boolean(account.email && account.email_verified_at);
    const loginPhoneVerified = Boolean(
      account.login_phone_number && account.login_phone_verified_at,
    );

    return {
      userId: account.user_id,
      name: account.name,
      username: account.username ?? null,
      email: account.email ?? null,
      loginPhoneNumber: account.login_phone_number ?? null,
      loginMethod: account.login_method,
      emailVerified,
      emailVerifiedAt: emailVerified ? toIsoTimestamp(account.email_verified_at) : null,
      loginPhoneVerified,
      loginPhoneVerifiedAt: loginPhoneVerified
        ? toIsoTimestamp(account.login_phone_verified_at)
        : null,
      status: account.status,
      createdAt: new Date(account.created_at).toISOString(),
    };
  }
}
