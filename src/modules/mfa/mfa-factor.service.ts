import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { verifyPasswordHash } from '../../auth/password-hashing';
import { AuditLogService } from '../security/services/audit-log.service';
import { PublishDomainEventService } from '../events/services/publish-domain-event.service';
import { RateLimitService } from '../rate-limiter/rate-limit.service';
import { MfaCryptographyService } from './mfa-cryptography.service';
import { MfaThrottledException } from './mfa-throttled.exception';
import { unwrapQueryRows } from '../../common/database';

type QueryManager = Pick<EntityManager, 'query'>;
type IdentityContext = { applicationId: string; userId: string; sessionId: string };

@Injectable()
export class MfaFactorService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cryptography: MfaCryptographyService,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
    private readonly rateLimits: RateLimitService,
  ) {}

  async status(input: Pick<IdentityContext, 'applicationId' | 'userId'>) {
    return this.withFallback(async () => {
      const factors = await this.dataSource.query(
        `SELECT method FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2
         ORDER BY CASE method WHEN 'totp' THEN 1 WHEN 'sms' THEN 2 WHEN 'passkey' THEN 3 END`,
        [input.applicationId, input.userId],
      );
      const [count] = await this.dataSource.query(
        `SELECT count(*)::int AS count FROM auth.mfa_backup_codes
         WHERE application_id = $1 AND user_id = $2 AND consumed_at IS NULL`,
        [input.applicationId, input.userId],
      );
      return {
        enabled: factors.length > 0,
        methods: factors.map((factor: { method: string }) => String(factor.method)),
        method: factors.length === 1 ? String(factors[0].method) : null,
        unusedBackupCodeCount: Number(count?.count ?? 0),
      };
    }, 'MFA status is temporarily unavailable.');
  }

  async startTotpEnrollment(input: IdentityContext & { password: string; appSlug: string }) {
    const secret = this.cryptography.generateTotpSecret();
    const encrypted = this.cryptography.encryptSecret(secret);
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    const outcome = await this.withFallback(() => this.dataSource.transaction(async (tx) => {
      const account = await this.lockAccountAndVerify(tx, input, input.password);
      const [existing] = await tx.query(
        `SELECT method FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 FOR UPDATE`,
        [input.applicationId, input.userId],
      );
      this.requireRecentSession(account.session, Boolean(existing));
      await tx.query(
        `DELETE FROM auth.mfa_enrollments WHERE application_id = $1 AND user_id = $2`,
        [input.applicationId, input.userId],
      );
      const [enrollment] = await tx.query(
        `INSERT INTO auth.mfa_enrollments
           (application_id, user_id, session_id, credential_version, method, encrypted_secret, expires_at)
         VALUES ($1, $2, $3, $4::bigint, 'totp', $5, $6)
         RETURNING enrollment_id`,
        [input.applicationId, input.userId, input.sessionId, account.credentialVersion, encrypted, expiresAt],
      );
      return {
        enrollmentId: String(enrollment.enrollment_id),
        otpauthUri: this.cryptography.totpUri(secret, input.appSlug, account.loginIdentifier),
        expiresAt: expiresAt.toISOString(),
      };
    }), 'TOTP enrollment is temporarily unavailable.');
    return outcome;
  }

  async confirmTotpEnrollment(input: IdentityContext & { enrollmentId: string; code: string }) {
    await this.enforceVerificationLimit(input.applicationId, input.userId);
    const result = await this.withFallback(() => this.dataSource.transaction(async (tx) => {
      const [enrollment] = await tx.query(
        `SELECT e.enrollment_id, e.encrypted_secret, e.first_accepted_step,
                e.first_code_digest, e.attempt_count, e.credential_version,
                e.expires_at, e.session_id, u.credential_version AS current_version,
                s.revoked_at, s.expires_at AS session_expires_at, s.hard_expires_at
         FROM auth.mfa_enrollments e
         JOIN identity.users u ON u.id = e.user_id AND u.application_id = e.application_id
         JOIN auth.sessions s ON s.id = e.session_id AND s.user_id = e.user_id
           AND s.application_id = e.application_id
         JOIN identity.user_configs c ON c.user_id = u.id
         WHERE e.enrollment_id = $1 AND e.application_id = $2 AND e.user_id = $3
           AND e.session_id = $4 AND u.deleted_at IS NULL AND c.status = 'active'
           AND (NOT c.is_banned OR c.ban_expires_at <= now())
         FOR UPDATE OF e, u, s, c`,
        [input.enrollmentId, input.applicationId, input.userId, input.sessionId],
      );
      if (!enrollment || new Date(enrollment.expires_at) <= new Date() || enrollment.revoked_at ||
          new Date(enrollment.session_expires_at) <= new Date() || new Date(enrollment.hard_expires_at) <= new Date())
        throw new BadRequestException('This MFA enrollment is invalid or expired. Start enrollment again.');
      if (String(enrollment.credential_version) !== String(enrollment.current_version))
        throw new ConflictException('The account credentials changed. Start MFA enrollment again.');
      if (Number(enrollment.attempt_count) >= 5)
        throw new BadRequestException('Too many MFA enrollment attempts. Start enrollment again.');

      const secret = this.cryptography.decryptSecret(Buffer.from(enrollment.encrypted_secret));
      const acceptedStep = await this.cryptography.matchingTotpStep(secret, input.code);
      if (acceptedStep === undefined) {
        const nextAttempt = Number(enrollment.attempt_count) + 1;
        await tx.query(
          `UPDATE auth.mfa_enrollments SET attempt_count = $2 WHERE enrollment_id = $1`,
          [input.enrollmentId, nextAttempt],
        );
        return { kind: 'invalid' as const };
      }

      if (enrollment.first_accepted_step === null || enrollment.first_accepted_step === undefined) {
        await tx.query(
          `UPDATE auth.mfa_enrollments
           SET first_accepted_step = $2, first_code_digest = $3
           WHERE enrollment_id = $1`,
          [input.enrollmentId, acceptedStep, this.cryptography.digest(input.code, 'totp-enrollment-code')],
        );
        return { kind: 'first' as const, nextCodeAt: this.cryptography.nextTotpAt() };
      }

      if (acceptedStep <= Number(enrollment.first_accepted_step))
        return { kind: 'wait' as const, nextCodeAt: this.cryptography.nextTotpAt() };
      if (enrollment.first_code_digest && this.cryptography.sameDigest(
        input.code,
        Buffer.from(enrollment.first_code_digest),
        'totp-enrollment-code',
      ))
        return { kind: 'wait' as const, nextCodeAt: this.cryptography.nextTotpAt() };

      const backupCodes = await this.activateFactorInTransaction(tx, {
        applicationId: input.applicationId,
        userId: input.userId,
        method: 'totp',
        encryptedSecret: Buffer.from(enrollment.encrypted_secret),
        lastAcceptedStep: acceptedStep,
      });
      await tx.query(`DELETE FROM auth.mfa_enrollments WHERE enrollment_id = $1`, [input.enrollmentId]);
      return { kind: 'activated' as const, backupCodes };
    }), 'TOTP verification is temporarily unavailable.');

    if (result.kind === 'invalid')
      throw new BadRequestException('The authenticator code is invalid. Wait for a new code and try again.');
    if (result.kind === 'wait')
      throw new ConflictException({
        code: 'MFA_NEXT_CODE_REQUIRED',
        message: 'Wait for a different authenticator code from the next 30-second time step.',
        details: { nextCodeAt: result.nextCodeAt },
      });
    if (result.kind === 'first')
      return { confirmed: false, nextCodeAt: result.nextCodeAt };
    return { backupCodes: result.backupCodes, signInRequired: true };
  }

  async regenerateBackupCodes(input: IdentityContext & { password: string }) {
    const codes = this.cryptography.createBackupCodes();
    await this.withFallback(() => this.dataSource.transaction(async (tx) => {
      const account = await this.lockAccountAndVerify(tx, input, input.password);
      this.requireRecentSession(account.session, true);
      const factors = await tx.query(
        `SELECT method FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 FOR UPDATE`,
        [input.applicationId, input.userId],
      );
      if (!factors.length) throw new ConflictException('MFA is not enabled for this account.');
      await tx.query(
        `DELETE FROM auth.mfa_backup_codes WHERE application_id = $1 AND user_id = $2`,
        [input.applicationId, input.userId],
      );
      for (const digest of codes.digests)
        await tx.query(
          `INSERT INTO auth.mfa_backup_codes(application_id, user_id, code_digest) VALUES ($1, $2, $3)`,
          [input.applicationId, input.userId, digest],
        );
      await this.auditLog.execute(tx, {
        applicationId: input.applicationId,
        actorUserId: input.userId,
        targetUserId: input.userId,
        action: 'mfa.backup_codes.regenerated',
        changes: { count: codes.codes.length },
      });
    }), 'Backup codes could not be regenerated right now.');
    return { backupCodes: codes.codes };
  }

  async disable(input: IdentityContext & { password: string }) {
    await this.withFallback(() => this.dataSource.transaction(async (tx) => {
      const account = await this.lockAccountAndVerify(tx, input, input.password);
      this.requireRecentSession(account.session, true);
      const factors = await tx.query(
        `SELECT method FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 FOR UPDATE`,
        [input.applicationId, input.userId],
      );
      if (!factors.length) throw new ConflictException('MFA is not enabled for this account.');
      await tx.query(`DELETE FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(`DELETE FROM auth.mfa_backup_codes WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(`DELETE FROM auth.mfa_pending_signins WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(`DELETE FROM auth.mfa_enrollments WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(`DELETE FROM auth.mfa_phone_challenges WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(`DELETE FROM auth.mfa_passkey_ceremonies WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      const [passkeyTable] = await tx.query(`SELECT to_regclass('auth.mfa_passkey_credentials') IS NOT NULL AS present`);
      if (passkeyTable?.present)
        await tx.query(`DELETE FROM auth.mfa_passkey_credentials WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(
        `UPDATE identity.users SET credential_version = credential_version + 1, updated_at = now()
         WHERE id = $1 AND application_id = $2`,
        [input.userId, input.applicationId],
      );
      const revoked = unwrapQueryRows<{ id: string }>(await tx.query(
        `UPDATE auth.sessions SET revoked_at = now(), updated_at = now()
         WHERE application_id = $1 AND user_id = $2 AND revoked_at IS NULL AND deleted_at IS NULL
         RETURNING id`,
        [input.applicationId, input.userId],
      ));
      for (const session of revoked) {
        await this.auditLog.execute(tx, {
          applicationId: input.applicationId,
          targetUserId: input.userId,
          action: 'session.revoked',
          changes: { sessionId: session.id, reason: 'mfa_disabled' },
        });
        await this.publishEvent.execute(tx, {
          applicationId: input.applicationId,
          eventType: 'session.revoked',
          aggregateType: 'session',
          aggregateId: session.id,
          payload: { sessionId: session.id, userId: input.userId, reason: 'mfa_disabled' },
        });
      }
      await this.auditLog.execute(tx, {
        applicationId: input.applicationId,
        actorUserId: input.userId,
        targetUserId: input.userId,
        action: 'mfa.disabled',
        changes: { methods: factors.map((factor: { method: string }) => factor.method) },
      });
    }), 'MFA could not be disabled right now.');
    return { enabled: false };
  }

  async removeMethod(input: IdentityContext & { password: string; method: 'totp' | 'sms' | 'passkey' }) {
    let remainingMethods: string[] = [];
    await this.withFallback(() => this.dataSource.transaction(async (tx) => {
      const account = await this.lockAccountAndVerify(tx, input, input.password);
      this.requireRecentSession(account.session, true);
      const factors = await tx.query(
        `SELECT method FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2
         ORDER BY CASE method WHEN 'totp' THEN 1 WHEN 'sms' THEN 2 WHEN 'passkey' THEN 3 END
         FOR UPDATE`,
        [input.applicationId, input.userId],
      ) as Array<{ method: string }>;
      if (!factors.some((factor) => factor.method === input.method))
        throw new ConflictException('This MFA method is not enabled for this account.');
      if (factors.length === 1)
        throw new ConflictException('Keep at least one MFA method enabled. Use the disable endpoint to turn off MFA.');

      await tx.query(
        `DELETE FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 AND method = $3`,
        [input.applicationId, input.userId, input.method],
      );
      if (input.method === 'passkey')
        await tx.query(`DELETE FROM auth.mfa_passkey_credentials WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(`DELETE FROM auth.mfa_pending_signins WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(`DELETE FROM auth.mfa_enrollments WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(`DELETE FROM auth.mfa_phone_challenges WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(`DELETE FROM auth.mfa_passkey_ceremonies WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
      await tx.query(
        `UPDATE identity.users SET credential_version = credential_version + 1, updated_at = now()
         WHERE id = $1 AND application_id = $2`,
        [input.userId, input.applicationId],
      );
      remainingMethods = factors.filter((factor) => factor.method !== input.method).map((factor) => factor.method);
      const revoked = unwrapQueryRows<{ id: string }>(await tx.query(
        `UPDATE auth.sessions SET revoked_at = now(), updated_at = now()
         WHERE application_id = $1 AND user_id = $2 AND revoked_at IS NULL AND deleted_at IS NULL
         RETURNING id`,
        [input.applicationId, input.userId],
      ));
      for (const session of revoked) {
        await this.auditLog.execute(tx, {
          applicationId: input.applicationId,
          targetUserId: input.userId,
          action: 'session.revoked',
          changes: { sessionId: session.id, reason: 'mfa_method_removed' },
        });
        await this.publishEvent.execute(tx, {
          applicationId: input.applicationId,
          eventType: 'session.revoked',
          aggregateType: 'session',
          aggregateId: session.id,
          payload: { sessionId: session.id, userId: input.userId, reason: 'mfa_method_removed' },
        });
      }
      await this.auditLog.execute(tx, {
        applicationId: input.applicationId,
        actorUserId: input.userId,
        targetUserId: input.userId,
        action: 'mfa.method_removed',
        changes: { method: input.method, remainingMethods },
      });
    }), 'MFA method could not be removed right now.');
    return { methods: remainingMethods, signInRequired: true };
  }

  async activateFactorInTransaction(
    tx: QueryManager,
    input: {
      applicationId: string;
      userId: string;
      method: 'totp' | 'sms' | 'passkey';
      encryptedSecret?: Buffer | null;
      phoneNumber?: string | null;
      lastAcceptedStep?: number | null;
      backupCodes?: { codes: string[]; digests: Buffer[] };
    },
  ): Promise<string[]> {
    const existingFactors = await tx.query(
      `SELECT method FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 FOR UPDATE`,
      [input.applicationId, input.userId],
    );
    const backupCodes = input.backupCodes ?? (existingFactors.length === 0 ? this.cryptography.createBackupCodes() : undefined);
    await tx.query(
      `INSERT INTO auth.mfa_factors(application_id,user_id,method,encrypted_secret,phone_number,last_accepted_step)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (application_id,user_id,method) DO UPDATE
       SET method = EXCLUDED.method, encrypted_secret = EXCLUDED.encrypted_secret,
           phone_number = EXCLUDED.phone_number, last_accepted_step = EXCLUDED.last_accepted_step,
           updated_at = now()`,
      [input.applicationId, input.userId, input.method, input.encryptedSecret ?? null,
        input.phoneNumber ?? null, input.lastAcceptedStep ?? null],
    );
    if (backupCodes) {
      await tx.query(
        `DELETE FROM auth.mfa_backup_codes WHERE application_id = $1 AND user_id = $2`,
        [input.applicationId, input.userId],
      );
      for (const digest of backupCodes.digests)
        await tx.query(
          `INSERT INTO auth.mfa_backup_codes(application_id,user_id,code_digest) VALUES ($1,$2,$3)`,
          [input.applicationId, input.userId, digest],
        );
    }
    await tx.query(
      `UPDATE identity.users SET credential_version = credential_version + 1, updated_at = now()
       WHERE id = $1 AND application_id = $2`,
      [input.userId, input.applicationId],
    );
    await tx.query(`DELETE FROM auth.mfa_pending_signins WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
    await tx.query(`DELETE FROM auth.mfa_enrollments WHERE application_id = $1 AND user_id = $2`, [input.applicationId, input.userId]);
    const [phoneTable] = await tx.query(`SELECT to_regclass('auth.mfa_phone_challenges') IS NOT NULL AS present`);
    if (phoneTable?.present)
      await tx.query(`DELETE FROM auth.mfa_phone_challenges WHERE application_id = $1 AND user_id = $2 AND session_id IS NOT NULL`, [input.applicationId, input.userId]);
    const revoked = unwrapQueryRows<{ id: string }>(await tx.query(
      `UPDATE auth.sessions SET revoked_at = now(), updated_at = now()
       WHERE application_id = $1 AND user_id = $2 AND revoked_at IS NULL AND deleted_at IS NULL RETURNING id`,
      [input.applicationId, input.userId],
    ));
    for (const session of revoked) {
      await this.auditLog.execute(tx, {
        applicationId: input.applicationId,
        targetUserId: input.userId,
        action: 'session.revoked',
        changes: { sessionId: session.id, reason: 'mfa_factor_changed' },
      });
      await this.publishEvent.execute(tx, {
        applicationId: input.applicationId,
        eventType: 'session.revoked',
        aggregateType: 'session',
        aggregateId: session.id,
        payload: { sessionId: session.id, userId: input.userId, reason: 'mfa_factor_changed' },
      });
    }
    await this.auditLog.execute(tx, {
      applicationId: input.applicationId,
      actorUserId: input.userId,
      targetUserId: input.userId,
      action: 'mfa.enabled',
      changes: { method: input.method, added: existingFactors.length === 0 ? input.method : undefined },
    });
    return backupCodes?.codes ?? [];
  }

  async lockAccountAndVerify(manager: QueryManager, input: IdentityContext, password: string) {
    const [account] = await manager.query(
      `SELECT COALESCE(u.email::text, u.login_phone_number) AS login_identifier,
              u.credential_version,
              credential.password_hash, s.created_at AS session_created_at,
              s.mfa_verified_at, s.revoked_at, s.expires_at AS session_expires_at,
              s.hard_expires_at, c.status, c.is_banned, c.ban_expires_at,
              a.status AS app_status
       FROM identity.users u
       JOIN identity.user_configs c ON c.user_id = u.id
       JOIN apps.applications a ON a.id = u.application_id
       JOIN auth.sessions s ON s.id = $3 AND s.user_id = u.id AND s.application_id = u.application_id
       LEFT JOIN identity.accounts credential ON credential.user_id = u.id AND credential.provider_id = 'credential'
       WHERE u.id = $1 AND u.application_id = $2 AND u.deleted_at IS NULL
       FOR UPDATE OF u, c, a, s`,
      [input.userId, input.applicationId, input.sessionId],
    );
    if (!account || account.app_status !== 'active' || account.status !== 'active' || account.revoked_at ||
        (account.is_banned && (!account.ban_expires_at || new Date(account.ban_expires_at) > new Date())) ||
        new Date(account.session_expires_at) <= new Date() || new Date(account.hard_expires_at) <= new Date())
      throw new UnauthorizedException('The account or session is no longer active. Sign in again.');
    if (!account.password_hash) throw new ConflictException('This account does not have a password credential.');
    let passwordValid = false;
    try {
      passwordValid = await verifyPasswordHash(account.password_hash, password);
    } catch {
      throw new ServiceUnavailableException('MFA verification is temporarily unavailable.');
    }
    if (!passwordValid) throw new UnauthorizedException('The current password is incorrect.');
    return {
      loginIdentifier: String(account.login_identifier).trim().toLowerCase(),
      credentialVersion: String(account.credential_version ?? 0),
      session: {
        createdAt: new Date(account.session_created_at),
        mfaVerifiedAt: account.mfa_verified_at ? new Date(account.mfa_verified_at) : null,
      },
    };
  }

  requireRecentSession(session: { createdAt: Date; mfaVerifiedAt: Date | null }, requireMfa: boolean): void {
    const cutoff = Date.now() - 10 * 60_000;
    if (requireMfa) {
      if (!session.mfaVerifiedAt || session.mfaVerifiedAt.getTime() < cutoff)
        throw new ForbiddenException('Complete MFA within the last 10 minutes before changing MFA settings.');
      return;
    }
    if (session.createdAt.getTime() < cutoff)
      throw new ForbiddenException('A recent app session is required to enroll MFA. Sign in again.');
  }

  private async withFallback<T>(work: () => Promise<T>, message: string): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(message);
    }
  }

  private async enforceVerificationLimit(applicationId: string, userId: string): Promise<void> {
    const result = await this.rateLimits.consume(`mfa-verify:${applicationId}:${userId}`, 5);
    if (!result.allowed) throw new MfaThrottledException(result.retryAfterSeconds);
  }
}
