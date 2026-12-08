import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ChallengeThrottledException } from '../../challenges/challenge-throttled.exception';
import { ChallengeCryptographyService } from '../../challenges/services/challenge-cryptography.service';
import { RateLimitService } from '../../rate-limiter/rate-limit.service';
import { SecurityRulesService } from '../../security/services/security-rules.service';

const PHONE_PATTERN = /^\+[1-9][0-9]{7,14}$/;
const PHONE_ISSUE_LIMIT = 5;
const IP_ISSUE_LIMIT = 30;
const CHALLENGE_LIFETIME_MS = 5 * 60_000;

@Injectable()
export class IssuePhoneRegistrationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cryptography: ChallengeCryptographyService,
    private readonly rateLimits: RateLimitService,
    private readonly securityRules: SecurityRulesService,
  ) {}

  async execute(input: { applicationId: string; phoneNumber: string; ipAddress?: string }) {
    try {
      const phoneNumber = input.phoneNumber.trim();
      if (!PHONE_PATTERN.test(phoneNumber))
        throw new BadRequestException('Use a phone number in international E.164 format.');

      const [app] = await this.dataSource.query(
        `SELECT id FROM apps.applications WHERE id = $1 AND status = 'active'`,
        [input.applicationId],
      );
      if (!app) throw new ForbiddenException('This app could not be found or is currently unavailable.');
      if (input.ipAddress)
        await this.securityRules.checkIp(this.dataSource.manager, {
          applicationId: input.applicationId,
          ipAddress: input.ipAddress,
          operation: 'registration',
        });

      const phoneKey = this.cryptography.digest(`${input.applicationId}:${phoneNumber}`);
      const phoneLimit = await this.rateLimits.consume(`phone-registration-issue:phone:${phoneKey}`, PHONE_ISSUE_LIMIT);
      if (!phoneLimit.allowed) throw new ChallengeThrottledException(phoneLimit.retryAfterSeconds);
      if (input.ipAddress) {
        const ipKey = this.cryptography.digest(`${input.applicationId}:${input.ipAddress}`);
        const ipLimit = await this.rateLimits.consume(`phone-registration-issue:ip:${ipKey}`, IP_ISSUE_LIMIT);
        if (!ipLimit.allowed) throw new ChallengeThrottledException(ipLimit.retryAfterSeconds);
      }

      const challengeId = this.cryptography.newChallengeId('otp');
      const proof = this.cryptography.newProof('otp');
      const expiresAt = new Date(Date.now() + CHALLENGE_LIFETIME_MS);
      await this.dataSource.query(
        `INSERT INTO auth.phone_registration_challenges
           (challenge_id, application_id, phone_number, code_digest, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (application_id, phone_number) DO UPDATE SET
           challenge_id = EXCLUDED.challenge_id,
           code_digest = EXCLUDED.code_digest,
           expires_at = EXCLUDED.expires_at,
           max_attempts = 5,
           attempt_count = 0,
           consumed_at = NULL,
           created_at = now()`,
        [challengeId, input.applicationId, phoneNumber, this.cryptography.digest(proof), expiresAt],
      );

      return {
        challengeId,
        expiresAt: expiresAt.toISOString(),
        proof,
        recipientPhone: phoneNumber,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Phone registration is temporarily unavailable.');
    }
  }
}
