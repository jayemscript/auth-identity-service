import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { hashPassword } from '../../../auth/password-hashing';
import { ChallengeCryptographyService } from '../../challenges/services/challenge-cryptography.service';
import { AuditLogService } from '../../security/services/audit-log.service';
import { PublishDomainEventService } from '../../events/services/publish-domain-event.service';
import { SecurityRulesService } from '../../security/services/security-rules.service';

type CompletionResult =
  | { kind: 'created'; userId: string }
  | { kind: 'invalid' }
  | { kind: 'phone-conflict' }
  | { kind: 'username-conflict' };

@Injectable()
export class CompletePhoneRegistrationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cryptography: ChallengeCryptographyService,
    private readonly securityRules: SecurityRulesService,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
  ) {}

  async execute(input: {
    applicationId: string;
    challengeId: string;
    code: string;
    name: string;
    password: string;
    username?: string;
    ipAddress?: string;
  }): Promise<{ userId: string }> {
    try {
      if (input.ipAddress)
        await this.securityRules.checkIp(this.dataSource.manager, {
          applicationId: input.applicationId,
          ipAddress: input.ipAddress,
          operation: 'registration',
        });

      const outcome = await this.dataSource.transaction(async (tx): Promise<CompletionResult> => {
        const [app] = await tx.query(
          `SELECT id FROM apps.applications WHERE id = $1 AND status = 'active' FOR UPDATE`,
          [input.applicationId],
        );
        if (!app) throw new ForbiddenException('This app could not be found or is currently unavailable.');

        const [challenge] = await tx.query(
          `SELECT challenge_id, phone_number, code_digest, expires_at,
                  max_attempts, attempt_count, consumed_at
           FROM auth.phone_registration_challenges
           WHERE challenge_id = $1 AND application_id = $2
           FOR UPDATE`,
          [input.challengeId, input.applicationId],
        );
        if (!challenge || challenge.consumed_at || new Date(challenge.expires_at) <= new Date() ||
            Number(challenge.attempt_count) >= Number(challenge.max_attempts))
          return { kind: 'invalid' };

        const expectedDigest = Buffer.from(this.cryptography.digest(input.code), 'hex');
        const actualDigest = Buffer.from(String(challenge.code_digest), 'hex');
        if (expectedDigest.length !== actualDigest.length ||
            !timingSafeEqual(expectedDigest, actualDigest)) {
          const nextAttempt = Number(challenge.attempt_count) + 1;
          const exhausted = nextAttempt >= Number(challenge.max_attempts);
          await tx.query(
            `UPDATE auth.phone_registration_challenges
             SET attempt_count = $2,
                 consumed_at = CASE WHEN $3 THEN now() ELSE NULL END,
                 code_digest = CASE WHEN $3 THEN '' ELSE code_digest END
             WHERE challenge_id = $1`,
            [input.challengeId, nextAttempt, exhausted],
          );
          return { kind: 'invalid' };
        }

        await tx.query(
          `UPDATE auth.phone_registration_challenges
           SET consumed_at = now(), code_digest = ''
           WHERE challenge_id = $1 AND consumed_at IS NULL`,
          [input.challengeId],
        );

        const phoneNumber = String(challenge.phone_number);
        const [phoneConflict] = await tx.query(
          `SELECT id FROM identity.users
           WHERE application_id = $1 AND login_phone_number = $2
           LIMIT 1`,
          [input.applicationId, phoneNumber],
        );
        if (phoneConflict) return { kind: 'phone-conflict' };

        const username = input.username?.trim().toLowerCase() ?? null;
        if (username) {
          const [usernameConflict] = await tx.query(
            `SELECT id FROM identity.users
             WHERE application_id = $1 AND username = $2::citext
             LIMIT 1`,
            [input.applicationId, username],
          );
          if (usernameConflict) return { kind: 'username-conflict' };
        }

        let passwordHash: string;
        try {
          passwordHash = await hashPassword(input.password);
        } catch {
          throw new ServiceUnavailableException('The password service is temporarily unavailable.');
        }

        const userId = randomUUID();
        await tx.query(
          `INSERT INTO identity.users
             (id, application_id, name, email, username, login_method,
              login_phone_number, login_phone_verified_at, email_verified, email_verified_at)
           VALUES ($1, $2, $3, NULL, $4, 'phone', $5, now(), false, NULL)`,
          [userId, input.applicationId, input.name.trim(), username, phoneNumber],
        );
        await tx.query(
          `INSERT INTO identity.accounts
             (id, account_id, provider_id, user_id, password_hash)
           VALUES ($1, $2, 'credential', $2, $3)`,
          [randomUUID(), userId, passwordHash],
        );
        await tx.query(
          `INSERT INTO identity.user_configs
             (id, user_id, creation_source, created_by_application_id,
              registration_cleanup_eligible)
           VALUES (gen_random_uuid(), $1, 'registration', $2, true)`,
          [userId, input.applicationId],
        );
        await this.auditLog.execute(tx, {
          applicationId: input.applicationId,
          targetUserId: userId,
          action: 'user.created',
          changes: { source: 'registration' },
        });
        await this.publishEvent.execute(tx, {
          applicationId: input.applicationId,
          eventType: 'user.created',
          aggregateType: 'user',
          aggregateId: userId,
          payload: { userId, source: 'registration' },
        });
        return { kind: 'created', userId };
      });

      if (outcome.kind === 'invalid')
        throw new BadRequestException('The phone verification code is invalid, expired, exhausted, or already used. Request a new code.');
      if (outcome.kind === 'phone-conflict')
        throw new ConflictException('A user with this phone number already exists in this app.');
      if (outcome.kind === 'username-conflict')
        throw new ConflictException('That username is already in use in this app.');
      return { userId: outcome.userId };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (isUniqueViolation(error))
        throw new ConflictException('A phone number or username already exists in this app.');
      throw new ServiceUnavailableException('Phone registration could not be completed right now. Request a new code and try again.');
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; driverError?: { code?: unknown } };
  return candidate.code === '23505' || candidate.driverError?.code === '23505';
}
