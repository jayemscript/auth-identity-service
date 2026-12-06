import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { RateLimitService } from '../rate-limiter/rate-limit.service';
import { MfaCryptographyService } from './mfa-cryptography.service';
import { MfaFactorService } from './mfa-factor.service';
import { MfaThrottledException } from './mfa-throttled.exception';

type QueryManager = Pick<EntityManager, 'query'>;

@Injectable()
export class MfaPhoneService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly crypto: MfaCryptographyService,
    private readonly factors: MfaFactorService,
    private readonly rateLimits: RateLimitService,
  ) {}

  async startEnrollment(input: {
    applicationId: string;
    userId: string;
    sessionId: string;
    password: string;
    phoneNumber: string;
  }) {
    const challengeId = randomUUID();
    const proof = this.crypto.generateOtpCode();
    const expiresAt = new Date(Date.now() + 5 * 60_000);
    try {
      await this.dataSource.transaction(async (tx) => {
        const account = await this.factors.lockAccountAndVerify(tx, input, input.password);
        const [currentFactor] = await tx.query(
          `SELECT method FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 FOR UPDATE`,
          [input.applicationId, input.userId],
        );
        this.factors.requireRecentSession(account.session, Boolean(currentFactor));
        const [collision] = await tx.query(
          `SELECT user_id FROM auth.mfa_factors
           WHERE application_id = $1 AND method = 'sms' AND phone_number = $2 AND user_id <> $3`,
          [input.applicationId, input.phoneNumber, input.userId],
        );
        if (collision) throw new ConflictException('That phone number is already enrolled in this app.');
        await tx.query(
          `DELETE FROM auth.mfa_phone_challenges
           WHERE application_id = $1 AND user_id = $2 AND session_id = $3 AND pending_signin_id IS NULL`,
          [input.applicationId, input.userId, input.sessionId],
        );
        await tx.query(
          `INSERT INTO auth.mfa_phone_challenges
             (challenge_id, application_id, user_id, session_id, credential_version, phone_number, code_digest, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [challengeId, input.applicationId, input.userId, input.sessionId, account.credentialVersion,
            input.phoneNumber, this.crypto.digest(proof, `mfa-phone-enroll:${input.userId}:${input.phoneNumber}`), expiresAt],
        );
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Phone verification is temporarily unavailable.');
    }
    return {
      enrollmentId: challengeId,
      method: 'sms',
      expiresAt: expiresAt.toISOString(),
      proof,
      recipientPhone: input.phoneNumber,
    };
  }

  async confirmEnrollment(input: {
    applicationId: string;
    userId: string;
    sessionId: string;
    enrollmentId: string;
    code: string;
  }) {
    const limit = await this.rateLimits.consume(`mfa-verify:${input.applicationId}:${input.userId}`, 5);
    if (!limit.allowed) throw new MfaThrottledException(limit.retryAfterSeconds);
    let invalid = false;
    let codes: string[] | undefined;
    try {
      await this.dataSource.transaction(async (tx) => {
        const [challenge] = await tx.query(
          `SELECT challenge.id, challenge.phone_number, challenge.code_digest, challenge.attempt_count,
                  challenge.expires_at, challenge.consumed_at, challenge.credential_version,
                  u.credential_version AS current_version, s.revoked_at,
                  s.expires_at AS session_expires_at, s.hard_expires_at,
                  c.status, c.is_banned, c.ban_expires_at, a.status AS app_status
           FROM auth.mfa_phone_challenges challenge
           JOIN identity.users u ON u.id = challenge.user_id
             AND u.application_id = challenge.application_id AND u.deleted_at IS NULL
           JOIN auth.sessions s ON s.id = challenge.session_id
             AND s.user_id = u.id AND s.application_id = u.application_id
           JOIN identity.user_configs c ON c.user_id = u.id
           JOIN apps.applications a ON a.id = u.application_id
           WHERE challenge.challenge_id = $1 AND challenge.application_id = $2 AND challenge.user_id = $3
             AND challenge.session_id = $4 AND challenge.pending_signin_id IS NULL
           FOR UPDATE OF challenge, u, s, c, a`,
          [input.enrollmentId, input.applicationId, input.userId, input.sessionId],
        );
        if (!challenge || challenge.consumed_at || new Date(challenge.expires_at) <= new Date() || Number(challenge.attempt_count) >= 5 ||
            challenge.revoked_at || new Date(challenge.session_expires_at) <= new Date() || new Date(challenge.hard_expires_at) <= new Date() ||
            challenge.app_status !== 'active' || challenge.status !== 'active' ||
            (challenge.is_banned && (!challenge.ban_expires_at || new Date(challenge.ban_expires_at) > new Date())))
          throw new BadRequestException('This phone verification is invalid or expired. Request a new code.');
        if (String(challenge.credential_version) !== String(challenge.current_version))
          throw new ConflictException('The account credentials changed. Start phone enrollment again.');
        const expected = this.crypto.digest(input.code, `mfa-phone-enroll:${input.userId}:${challenge.phone_number}`);
        const actual = Buffer.from(challenge.code_digest);
        if (!/^[0-9]{6}$/.test(input.code) || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
          const attempts = Math.min(5, Number(challenge.attempt_count) + 1);
          await tx.query(`UPDATE auth.mfa_phone_challenges SET attempt_count = $2 WHERE id = $1`, [challenge.id, attempts]);
          invalid = true;
          return;
        }
        const [collision] = await tx.query(
          `SELECT user_id FROM auth.mfa_factors
           WHERE application_id = $1 AND method = 'sms' AND phone_number = $2 AND user_id <> $3`,
          [input.applicationId, challenge.phone_number, input.userId],
        );
        if (collision) throw new ConflictException('That phone number is already enrolled in this app.');
        await tx.query(
          `UPDATE auth.mfa_phone_challenges SET consumed_at = now() WHERE id = $1`,
          [challenge.id],
        );
        await tx.query(
          `UPDATE identity.users SET phone_number = $3, phone_verified_at = now(), updated_at = now()
           WHERE id = $1 AND application_id = $2`,
          [input.userId, input.applicationId, challenge.phone_number],
        );
        codes = await this.factors.activateFactorInTransaction(tx, {
          applicationId: input.applicationId,
          userId: input.userId,
          method: 'sms',
          phoneNumber: String(challenge.phone_number),
        });
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Phone verification is temporarily unavailable.');
    }
    if (invalid) throw new BadRequestException('The phone verification code is invalid. Request a fresh code if needed.');
    return { backupCodes: codes ?? [], signInRequired: true };
  }

  async issueSignInCode(input: { applicationId: string; pendingToken: string }) {
    const tokenDigest = this.crypto.digest(input.pendingToken, 'pending-signin-token');
    let pending: Record<string, any> | undefined;
    try {
      [pending] = await this.dataSource.query(
        `SELECT p.id, p.user_id, p.expires_at, p.credential_version, f.phone_number
         FROM auth.mfa_pending_signins p
         JOIN auth.mfa_factors f ON f.application_id = p.application_id AND f.user_id = p.user_id
           AND f.method = 'sms'
         JOIN identity.users u ON u.id = p.user_id AND u.application_id = p.application_id
           AND u.deleted_at IS NULL AND u.credential_version = p.credential_version
           AND u.phone_verified_at IS NOT NULL AND u.phone_number = f.phone_number
         JOIN identity.user_configs c ON c.user_id = u.id AND c.status = 'active'
           AND (NOT c.is_banned OR c.ban_expires_at <= now())
         JOIN apps.applications a ON a.id = p.application_id AND a.status = 'active'
         WHERE p.token_digest = $1 AND p.application_id = $2
           AND p.consumed_at IS NULL AND p.expires_at > now()
           AND NOT EXISTS (
             SELECT 1 FROM security.account_lockouts lockout
             WHERE lockout.application_id = p.application_id AND lockout.user_id = p.user_id
               AND lockout.unlocked_at IS NULL AND lockout.deleted_at IS NULL AND lockout.locked_until > now()
           )`,
        [tokenDigest, input.applicationId],
      );
    } catch {
      throw new ServiceUnavailableException('Phone verification is temporarily unavailable.');
    }
    if (!pending) throw new BadRequestException('This continuation does not have an active phone factor.');
    const rate = await this.rateLimits.consume(`mfa-sms-issue:${input.applicationId}:${pending.user_id}`, 5);
    if (!rate.allowed) throw new MfaThrottledException(rate.retryAfterSeconds);

    const challengeId = randomUUID();
    const proof = this.crypto.generateOtpCode();
    const expiresAt = new Date(Math.min(Date.now() + 5 * 60_000, new Date(pending.expires_at).getTime()));
    try {
      await this.dataSource.transaction(async (tx) => {
        const [locked] = await tx.query(
          `SELECT id, user_id, expires_at, consumed_at FROM auth.mfa_pending_signins
           WHERE id = $1 AND application_id = $2 FOR UPDATE`,
          [pending.id, input.applicationId],
        );
        if (!locked || locked.consumed_at || new Date(locked.expires_at) <= new Date())
          throw new BadRequestException('This MFA continuation is invalid or expired.');
        const [previous] = await tx.query(
          `SELECT id, attempt_count FROM auth.mfa_phone_challenges WHERE pending_signin_id = $1 FOR UPDATE`,
          [pending.id],
        );
        if (Number(previous?.attempt_count ?? 0) >= 5)
          throw new BadRequestException('Too many phone code attempts. Start a new sign-in.');
        const digest = this.crypto.digest(proof, `mfa-phone-signin:${pending.id}:${pending.phone_number}`);
        if (previous) {
          await tx.query(
            `UPDATE auth.mfa_phone_challenges
             SET challenge_id = $2, code_digest = $3, expires_at = $4, consumed_at = NULL,
                 credential_version = $5
             WHERE id = $1`,
            [previous.id, challengeId, digest, expiresAt, pending.credential_version],
          );
        } else {
          await tx.query(
            `INSERT INTO auth.mfa_phone_challenges
               (challenge_id, application_id, user_id, pending_signin_id, credential_version, phone_number, code_digest, expires_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [challengeId, input.applicationId, pending.user_id, pending.id, pending.credential_version, pending.phone_number, digest, expiresAt],
          );
        }
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Phone verification is temporarily unavailable.');
    }
    return {
      challengeId,
      method: 'sms',
      expiresAt: expiresAt.toISOString(),
      proof,
      recipientPhone: String(pending.phone_number),
    };
  }

  async verifySignInCode(
    tx: QueryManager,
    input: { applicationId: string; userId: string; pendingId: string; challengeId?: string; code?: string },
  ): Promise<boolean> {
    if (!input.challengeId || !input.code) return false;
    const [challenge] = await tx.query(
      `SELECT id, phone_number, code_digest, attempt_count, expires_at, consumed_at
       FROM auth.mfa_phone_challenges
       WHERE challenge_id = $1 AND application_id = $2 AND user_id = $3
         AND pending_signin_id = $4 FOR UPDATE`,
      [input.challengeId, input.applicationId, input.userId, input.pendingId],
    );
    if (!challenge || challenge.consumed_at || new Date(challenge.expires_at) <= new Date() || Number(challenge.attempt_count) >= 5)
      return false;
    const [factor] = await tx.query(
      `SELECT 1 FROM auth.mfa_factors f
       JOIN identity.users u ON u.id = f.user_id AND u.application_id = f.application_id
       WHERE f.application_id = $1 AND f.user_id = $2 AND f.method = 'sms'
         AND f.phone_number = $3 AND u.phone_number = f.phone_number AND u.phone_verified_at IS NOT NULL`,
      [input.applicationId, input.userId, challenge.phone_number],
    );
    if (!factor) return false;
    const expected = this.crypto.digest(input.code, `mfa-phone-signin:${input.pendingId}:${challenge.phone_number}`);
    const actual = Buffer.from(challenge.code_digest);
    if (!/^\d{6}$/.test(input.code) || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      const attempts = Math.min(5, Number(challenge.attempt_count) + 1);
      await tx.query(`UPDATE auth.mfa_phone_challenges SET attempt_count = $2 WHERE id = $1`, [challenge.id, attempts]);
      return false;
    }
    await tx.query(`UPDATE auth.mfa_phone_challenges SET consumed_at = now() WHERE id = $1`, [challenge.id]);
    return true;
  }
}
