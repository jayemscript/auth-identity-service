import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { unwrapQueryRows } from '../../../common/database';
import type { EmailVerificationStatusDto } from '../dtos/email-verification-status.dto';

type EmailVerificationStatusRow = {
  email: string | null;
  email_verified_at: Date | null;
};

@Injectable()
export class GetEmailVerificationStatusService {
  constructor(private readonly dataSource: DataSource) {}

  async execute(userId: string, applicationId: string): Promise<EmailVerificationStatusDto> {
    const [user] = unwrapQueryRows<EmailVerificationStatusRow>(await this.dataSource.query(
      `SELECT email, email_verified_at
       FROM identity.users
       WHERE id = $1
         AND application_id = $2
         AND deleted_at IS NULL
       LIMIT 1`,
      [userId, applicationId],
    ));

    if (!user)
      throw new NotFoundException('No active account was found in this app.');

    const emailVerified = Boolean(user.email && user.email_verified_at);
    return {
      emailVerified,
      emailVerifiedAt: emailVerified ? user.email_verified_at : null,
    };
  }
}
