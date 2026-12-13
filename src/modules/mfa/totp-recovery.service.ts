import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ChallengeCryptographyService } from '../challenges/services/challenge-cryptography.service';
import { MfaThrottledException } from './mfa-throttled.exception';
import { RateLimitService } from '../rate-limiter/rate-limit.service';
import { AuditLogService } from '../security/services/audit-log.service';
import { UserDevicesService } from '../security/services/user-devices.service';
import { PublishDomainEventService } from '../events/services/publish-domain-event.service';
import { MfaCryptographyService } from './mfa-cryptography.service';
import { unwrapQueryRows } from '../../common/database';

type RecoveryBinding = { pendingDigest: string; deviceHash: string | null };

@Injectable()
export class TotpRecoveryService {
  private readonly logger = new Logger(TotpRecoveryService.name);
  constructor(
    private readonly db: DataSource,
    private readonly mfa: MfaCryptographyService,
    private readonly challenges: ChallengeCryptographyService,
    private readonly rateLimits: RateLimitService,
    private readonly audit: AuditLogService,
    private readonly devices: UserDevicesService,
    private readonly publishEvent: PublishDomainEventService,
  ) {}

  async issue(appId: string, pendingToken: string, deviceId?: string) {
    this.requireString(pendingToken, 'pendingToken');
    const pendingDigest = this.mfa.digest(pendingToken, 'pending-signin-token');
    const [row] = await this.db.query(
      `SELECT p.id, p.user_id, p.credential_version, p.device_hash, p.attempt_count,
              p.expires_at, u.email::text AS email
       FROM auth.mfa_pending_signins p
       JOIN identity.users u ON u.id = p.user_id AND u.application_id = p.application_id
       JOIN identity.user_configs c ON c.user_id = u.id
       WHERE p.token_digest = $1 AND p.application_id = $2
         AND p.primary_method IN ('password', 'device_verification')
         AND p.consumed_at IS NULL AND p.expires_at > now() AND p.attempt_count < 5
         AND u.deleted_at IS NULL AND u.email_verified_at IS NOT NULL AND c.status = 'active'
         AND (NOT c.is_banned OR c.ban_expires_at <= now())
         AND NOT EXISTS (SELECT 1 FROM security.account_lockouts l WHERE l.application_id = u.application_id
                         AND l.user_id = u.id AND l.unlocked_at IS NULL AND l.deleted_at IS NULL AND l.locked_until > now())
         AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.application_id = u.application_id
                     AND f.user_id = u.id AND f.method = 'totp')
       FOR UPDATE OF p, u, c`,
      [pendingDigest, appId],
    );
    if (!row) throw new BadRequestException('This sign-in cannot start authenticator recovery. Sign in again.');
    this.assertDeviceBinding(appId, row.user_id, row.device_hash, deviceId);

    const limit = await this.rateLimits.consume(`totp-recovery:issue:${appId}:${row.user_id}`, 5);
    if (!limit.allowed) throw new MfaThrottledException(limit.retryAfterSeconds);

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const challengeId = `otp_${randomBytes(16).toString('hex')}`;
    const expiresAt = new Date(Math.min(Date.now() + 300_000, new Date(row.expires_at).getTime()));
    await this.db.transaction(async (tx) => {
      const [current] = await tx.query(
        `SELECT p.id FROM auth.mfa_pending_signins p
         JOIN identity.users u ON u.id = p.user_id AND u.application_id = p.application_id
         JOIN identity.user_configs c ON c.user_id = u.id
         WHERE p.id = $1 AND p.application_id = $2 AND p.token_digest = $3
           AND p.consumed_at IS NULL AND p.expires_at > now() AND p.attempt_count < 5
           AND p.credential_version = u.credential_version AND u.deleted_at IS NULL
           AND u.email_verified_at IS NOT NULL AND c.status = 'active'
           AND (NOT c.is_banned OR c.ban_expires_at <= now())
           AND NOT EXISTS (SELECT 1 FROM security.account_lockouts l WHERE l.application_id = u.application_id
                           AND l.user_id = u.id AND l.unlocked_at IS NULL AND l.deleted_at IS NULL AND l.locked_until > now())
         FOR UPDATE OF p, u, c`,
        [row.id, appId, pendingDigest],
      );
      if (!current) throw new BadRequestException('This sign-in cannot start authenticator recovery. Sign in again.');
      // The table has one row per app/purpose/account; replace it atomically so an old code cannot race a resend.
      await tx.query(
        `INSERT INTO challenges.otp_challenges
           (challenge_id, application_id, purpose, user_id, recipient_email, credential_version,
            target, operation_data, proof_digest, expires_at, max_attempts, attempt_count, consumed_at, created_at)
         VALUES ($1, $2, 'totp-recovery', $3, $4, $5, $6, $7::jsonb, $8, $9, 5, 0, NULL, now())
         ON CONFLICT (application_id, purpose, user_id) DO UPDATE SET
           challenge_id = EXCLUDED.challenge_id, recipient_email = EXCLUDED.recipient_email,
           credential_version = EXCLUDED.credential_version, target = EXCLUDED.target,
           operation_data = EXCLUDED.operation_data, proof_digest = EXCLUDED.proof_digest,
           expires_at = EXCLUDED.expires_at, max_attempts = 5, attempt_count = 0,
           consumed_at = NULL, created_at = now()`,
        [challengeId, appId, row.user_id, row.email, row.credential_version, String(row.id),
          JSON.stringify({ pendingDigest: pendingDigest.toString('hex'), deviceHash: row.device_hash?.toString('hex') ?? null }),
          this.challenges.digest(code), expiresAt],
      );
    });
    return { challengeId, method: 'otp', expiresAt: expiresAt.toISOString(), proof: code, recipientEmail: row.email };
  }

  async verify(appId: string, challengeId: string, pendingToken: string, proof: string, deviceId?: string) {
    this.requireString(pendingToken, 'pendingToken');
    this.requireString(proof, 'proof');
    const pendingDigest = this.mfa.digest(pendingToken, 'pending-signin-token');
    const [target] = await this.db.query(
      `SELECT user_id FROM challenges.otp_challenges WHERE challenge_id = $1 AND application_id = $2 AND purpose = 'totp-recovery'`,
      [challengeId, appId],
    );
    if (!target) throw new BadRequestException('The recovery code is invalid or expired. Request a new code.');
    const verificationLimit = await this.rateLimits.consume(`totp-recovery:verify:${appId}:${target.user_id}`, 5);
    if (!verificationLimit.allowed) throw new MfaThrottledException(verificationLimit.retryAfterSeconds);
    const secret = this.mfa.generateTotpSecret();
    const recoveryId = randomBytes(32).toString('base64url');
    const result = await this.db.transaction(async (tx) => {
      const [otp] = await tx.query(
        `SELECT * FROM challenges.otp_challenges WHERE challenge_id = $1 AND application_id = $2
         AND purpose = 'totp-recovery' FOR UPDATE`, [challengeId, appId],
      );
      if (!otp || otp.consumed_at || new Date(otp.expires_at) <= new Date() || Number(otp.attempt_count) >= 5)
        throw new BadRequestException('The recovery code is invalid or expired. Request a new code.');
      const [pending] = await tx.query(
        `SELECT p.*, u.credential_version AS current_version, u.email_verified_at, u.deleted_at,
                c.status, c.is_banned, c.ban_expires_at
         FROM auth.mfa_pending_signins p
         JOIN identity.users u ON u.id = p.user_id AND u.application_id = p.application_id
         JOIN identity.user_configs c ON c.user_id = u.id
         WHERE p.id = $1 AND p.application_id = $2
           AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.application_id = u.application_id
                       AND f.user_id = u.id AND f.method = 'totp')
           AND NOT EXISTS (SELECT 1 FROM security.account_lockouts l WHERE l.application_id = u.application_id
                           AND l.user_id = u.id AND l.unlocked_at IS NULL AND l.deleted_at IS NULL AND l.locked_until > now())
         FOR UPDATE OF p, u, c`, [otp.target, appId],
      );
      const binding = otp.operation_data as RecoveryBinding;
      if (!pending || pending.consumed_at || new Date(pending.expires_at) <= new Date() ||
          Number(pending.attempt_count) >= 5 || String(pending.credential_version) !== String(pending.current_version) ||
          pending.deleted_at || !pending.email_verified_at || pending.status !== 'active' ||
          (pending.is_banned && new Date(pending.ban_expires_at) > new Date()) ||
          !this.mfa.sameDigest(pendingToken, Buffer.from(pending.token_digest), 'pending-signin-token') ||
          binding.pendingDigest !== pendingDigest.toString('hex'))
        throw new ConflictException('The pending sign-in changed or expired. Start again.');
      this.assertDeviceBinding(appId, pending.user_id, pending.device_hash, deviceId);
      if (!this.challenges.matchesDigest(proof, otp.proof_digest)) {
        await tx.query(
          `UPDATE challenges.otp_challenges SET attempt_count = attempt_count + 1,
             consumed_at = CASE WHEN attempt_count + 1 >= max_attempts THEN now() ELSE NULL END,
             proof_digest = CASE WHEN attempt_count + 1 >= max_attempts THEN '' ELSE proof_digest END
           WHERE challenge_id = $1`, [challengeId],
        );
        await tx.query('UPDATE auth.mfa_pending_signins SET attempt_count = attempt_count + 1 WHERE id = $1', [pending.id]);
        return { kind: 'invalid' as const };
      }
      await tx.query("UPDATE challenges.otp_challenges SET consumed_at = now(), proof_digest = '' WHERE challenge_id = $1", [challengeId]);
      await tx.query('UPDATE auth.mfa_pending_signins SET consumed_at = now() WHERE id = $1', [pending.id]);
      const expiresAt = new Date(Date.now() + 600_000);
      await tx.query(
        `INSERT INTO auth.mfa_recovery_enrollments
           (application_id, user_id, recovery_digest, credential_version, encrypted_secret, device_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (application_id, user_id) DO UPDATE SET recovery_digest = EXCLUDED.recovery_digest,
           credential_version = EXCLUDED.credential_version, encrypted_secret = EXCLUDED.encrypted_secret,
           device_hash = EXCLUDED.device_hash, first_accepted_step = NULL, first_code_digest = NULL,
           attempt_count = 0, expires_at = EXCLUDED.expires_at`,
        [appId, pending.user_id, this.mfa.digest(recoveryId, 'totp-recovery-id'), pending.credential_version,
          this.mfa.encryptSecret(secret), pending.device_hash, expiresAt],
      );
      return { kind: 'verified' as const, recoveryId,
        otpauthUri: this.mfa.totpUri(secret, 'Auth Identity', pending.email), expiresAt: expiresAt.toISOString() };
    });
    if (result.kind === 'invalid') throw new BadRequestException('The recovery code is invalid. Try again while attempts remain.');
    const { kind: _kind, ...response } = result;
    return response;
  }

  async confirm(appId: string, recoveryId: string, code: string, deviceId?: string) {
    this.requireString(recoveryId, 'recoveryId');
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new BadRequestException('code must be a six-digit string.');
    let stage = 'load-recovery';
    try {
    const [target] = await this.db.query(
      `SELECT user_id FROM auth.mfa_recovery_enrollments WHERE application_id = $1 AND recovery_digest = $2`,
      [appId, this.mfa.digest(recoveryId, 'totp-recovery-id')],
    );
    if (!target) throw new BadRequestException('Recovery setup is invalid or expired. Start again.');
    stage = 'rate-limit';
    const limit = await this.rateLimits.consume(`totp-recovery:confirm:${appId}:${target.user_id}`, 5);
    if (!limit.allowed) throw new MfaThrottledException(limit.retryAfterSeconds);
    const codes = this.mfa.createBackupCodes();
    const result = await this.db.transaction(async (tx) => {
      stage = 'lock-recovery-and-account';
      const [enrollment] = await tx.query(
        `SELECT e.*, u.credential_version AS current_version, u.email::text AS email,
                u.deleted_at, c.status, c.is_banned, c.ban_expires_at
         FROM auth.mfa_recovery_enrollments e
         JOIN identity.users u ON u.id = e.user_id AND u.application_id = e.application_id
         JOIN identity.user_configs c ON c.user_id = u.id
         WHERE e.application_id = $1 AND e.recovery_digest = $2
           AND NOT EXISTS (SELECT 1 FROM security.account_lockouts l WHERE l.application_id = u.application_id
                           AND l.user_id = u.id AND l.unlocked_at IS NULL AND l.deleted_at IS NULL AND l.locked_until > now())
         FOR UPDATE OF e, u, c`,
        [appId, this.mfa.digest(recoveryId, 'totp-recovery-id')],
      );
      if (!enrollment || new Date(enrollment.expires_at) <= new Date() ||
          String(enrollment.credential_version) !== String(enrollment.current_version) || enrollment.deleted_at ||
          enrollment.status !== 'active' || (enrollment.is_banned && new Date(enrollment.ban_expires_at) > new Date()))
        throw new BadRequestException('Recovery setup expired or is no longer eligible. Start again.');
      this.assertDeviceBinding(appId, enrollment.user_id, enrollment.device_hash, deviceId);
      if (Number(enrollment.attempt_count) >= 5) throw new BadRequestException('Recovery attempts are exhausted. Start again.');
      stage = 'verify-new-totp';
      const step = await this.mfa.matchingTotpStep(this.mfa.decryptSecret(Buffer.from(enrollment.encrypted_secret)), code);
      if (step === undefined) {
        await tx.query('UPDATE auth.mfa_recovery_enrollments SET attempt_count = attempt_count + 1 WHERE id = $1', [enrollment.id]);
        return { kind: 'invalid' as const };
      }
      if (enrollment.first_accepted_step == null) {
        await tx.query('UPDATE auth.mfa_recovery_enrollments SET first_accepted_step = $2, first_code_digest = $3 WHERE id = $1',
          [enrollment.id, step, this.mfa.digest(code, 'totp-enrollment-code')]);
        return { kind: 'first' as const, nextCodeAt: new Date((step + 1) * 30_000).toISOString() };
      }
      if (step <= Number(enrollment.first_accepted_step) || this.mfa.sameDigest(code, Buffer.from(enrollment.first_code_digest), 'totp-enrollment-code'))
        return { kind: 'wait' as const, nextCodeAt: new Date((Number(enrollment.first_accepted_step) + 1) * 30_000).toISOString() };

      const [factor] = await tx.query(
        `SELECT id FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 AND method = 'totp' FOR UPDATE`,
        [appId, enrollment.user_id],
      );
      if (!factor) throw new ConflictException('The TOTP factor is no longer enrolled. Start a new sign-in.');

      stage = 'replace-totp-factor';
      await tx.query(`UPDATE auth.mfa_factors SET encrypted_secret = $3, last_accepted_step = $4, updated_at = now()
        WHERE application_id = $1 AND user_id = $2 AND method = 'totp'`, [appId, enrollment.user_id, enrollment.encrypted_secret, step]);
      stage = 'rotate-backup-codes';
      await tx.query('DELETE FROM auth.mfa_backup_codes WHERE application_id = $1 AND user_id = $2', [appId, enrollment.user_id]);
      for (const digest of codes.digests)
        await tx.query('INSERT INTO auth.mfa_backup_codes(application_id, user_id, code_digest) VALUES ($1, $2, $3)', [appId, enrollment.user_id, digest]);
      stage = 'increment-credential-version';
      await tx.query('UPDATE identity.users SET credential_version = credential_version + 1, updated_at = now() WHERE id = $1 AND application_id = $2', [enrollment.user_id, appId]);
      stage = 'revoke-sessions';
      const sessions = unwrapQueryRows<{ id: string }>(await tx.query(
        `UPDATE auth.sessions SET revoked_at = now(), updated_at = now()
         WHERE application_id = $1 AND user_id = $2 AND revoked_at IS NULL AND deleted_at IS NULL RETURNING id`,
        [appId, enrollment.user_id],
      ));
      stage = 'invalidate-trusted-devices';
      await tx.query('UPDATE security.user_devices SET verified_credential_version = NULL WHERE application_id = $1 AND user_id = $2', [appId, enrollment.user_id]);
      stage = 'clear-pending-authentication';
      await tx.query('DELETE FROM auth.mfa_pending_signins WHERE application_id = $1 AND user_id = $2', [appId, enrollment.user_id]);
      await tx.query('DELETE FROM auth.mfa_enrollments WHERE application_id = $1 AND user_id = $2', [appId, enrollment.user_id]);
      await tx.query('DELETE FROM auth.mfa_phone_challenges WHERE application_id = $1 AND user_id = $2', [appId, enrollment.user_id]);
      await tx.query('DELETE FROM auth.mfa_passkey_ceremonies WHERE application_id = $1 AND user_id = $2', [appId, enrollment.user_id]);
      await tx.query('DELETE FROM auth.mfa_recovery_enrollments WHERE application_id = $1 AND user_id = $2', [appId, enrollment.user_id]);
      const recoveredAt = new Date().toISOString();
      stage = 'write-audit-events-and-notification';
      await this.audit.execute(tx, { applicationId: appId, actorUserId: enrollment.user_id, targetUserId: enrollment.user_id,
        action: 'mfa.totp.recovered', changes: { revokedSessions: sessions.length } });
      for (const session of sessions)
        await this.publishEvent.execute(tx, { applicationId: appId, eventType: 'session.revoked', aggregateType: 'session',
          aggregateId: session.id, payload: { sessionId: session.id, userId: enrollment.user_id, reason: 'totp_recovered' } });
      await this.publishEvent.execute(tx, { applicationId: appId, eventType: 'user.mfa.totp.recovered', aggregateType: 'user',
        aggregateId: enrollment.user_id, payload: { userId: enrollment.user_id, recoveredAt } });
      await tx.query('INSERT INTO auth.mfa_recovery_notifications(application_id, user_id, recipient_email, recovered_at) VALUES ($1, $2, $3, $4)',
        [appId, enrollment.user_id, enrollment.email, recoveredAt]);
      return { kind: 'recovered' as const, recoveredAt };
    });
    if (result.kind === 'invalid') throw new BadRequestException('The authenticator code is invalid. Try again while attempts remain.');
    if (result.kind === 'wait') throw new ConflictException({ code: 'MFA_NEXT_CODE_REQUIRED', message: 'Wait for a different code from a later 30-second time step.', details: { nextCodeAt: result.nextCodeAt } });
    return result.kind === 'first'
      ? { confirmed: false, nextCodeAt: result.nextCodeAt }
      : { backupCodes: codes.codes, recoveredAt: result.recoveredAt, signInRequired: true };
    } catch (error) {
      if (!(error instanceof HttpException)) this.logUnexpectedFailure(stage, error);
      throw error;
    }
  }

  private requireString(value: unknown, name: string): asserts value is string {
    if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`${name} is required.`);
  }

  private assertDeviceBinding(appId: string, userId: string, stored: Buffer | null, deviceId?: string) {
    if (!stored) return;
    if (!deviceId) throw new BadRequestException('The original deviceId is required for this recovery.');
    let digest: Buffer;
    try { digest = Buffer.from(this.devices.deviceDigest({ applicationId: appId, userId, deviceId }), 'hex'); }
    catch { throw new BadRequestException('The original deviceId does not match this recovery.'); }
    const expected = Buffer.from(stored);
    if (digest.length !== expected.length || !timingSafeEqual(digest, expected))
      throw new BadRequestException('The original deviceId does not match this recovery.');
  }

  private logUnexpectedFailure(stage: string, error: unknown): void {
    const value = (error && typeof error === 'object' ? error : {}) as {
      name?: string;
      code?: string;
      constraint?: string;
      table?: string;
      column?: string;
      driverError?: { code?: string; constraint?: string; table?: string; column?: string };
    };
    const driver = value.driverError;
    this.logger.error(JSON.stringify({
      stage,
      name: value.name ?? 'UnknownError',
      code: driver?.code ?? value.code ?? null,
      constraint: driver?.constraint ?? value.constraint ?? null,
      table: driver?.table ?? value.table ?? null,
      column: driver?.column ?? value.column ?? null,
    }));
  }
}
