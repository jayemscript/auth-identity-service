import { BadRequestException, ConflictException, HttpException, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { randomBytes, randomUUID } from 'node:crypto';
import { AuthTokenPairResponseDto } from '../dtos';
import { signAccessToken } from '../../../common/security/sign-access-token';
import { LoginAttemptsService, SecurityRulesService, UserDevicesService, AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { normalizeIpAddress } from '../../../common/security/normalize-ip-address';
import { digestLoginSubject } from '../../security/services/security-digest';
import { isFreshTotpStep, matchesDeviceBinding, MfaCryptographyService } from '../../mfa/mfa-cryptography.service';
import { MfaThrottledException } from '../../mfa/mfa-throttled.exception';
import { RateLimitService } from '../../rate-limiter/rate-limit.service';
import { MfaPhoneService } from '../../mfa/mfa-phone.service';
import { MfaPasskeyService } from '../../mfa/mfa-passkey.service';
import { unwrapQueryRows } from '../../../common/database';

export interface SessionFinalizationInput {
  appId: string;
  appSlug: string;
  userId: string;
  credentialVersion: string;
  expectedLoginContact?: { method: 'email' | 'phone'; value: string };
  identifierHash?: string;
  ipAddress?: string;
  deviceId?: string;
  recordPasswordSuccess?: boolean;
  includeEmailVerificationDetails?: boolean;
  requireVerifiedDevice?: boolean;
  markDeviceVerified?: boolean;
  staleStateIsConflict?: boolean;
}

export interface FinalizedSession extends AuthTokenPairResponseDto {
  userName: string;
}

export interface MfaRequiredResult {
  kind: 'mfa-required';
  pendingToken: string;
  expiresAt: string;
  methods: string[];
}

export type SessionFinalizationResult = FinalizedSession | MfaRequiredResult | undefined;

export interface MfaCompletionInput {
  pendingToken: string;
  method: 'totp' | 'backup-code' | 'sms' | 'passkey';
  code?: string;
  challengeId?: string;
  deviceId?: string;
  passkey?: { ceremonyId: string; credentialId?: string; newCounter?: number; verified: boolean };
}

@Injectable()
export class SessionFinalizerService {
  private readonly logger = new Logger(SessionFinalizerService.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly dataSource: DataSource,
    private readonly securityRules: SecurityRulesService,
    private readonly loginAttempts: LoginAttemptsService,
    private readonly devices: UserDevicesService,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
    private readonly mfaCryptography: MfaCryptographyService,
    private readonly rateLimits: RateLimitService,
    private readonly mfaPhone: MfaPhoneService,
    private readonly mfaPasskey: MfaPasskeyService,
  ) {}

  async execute(input: SessionFinalizationInput): Promise<SessionFinalizationResult> {
    let stage = 'prepare';
    try {
      return await this.finalize(input, undefined, (nextStage) => { stage = nextStage; });
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() < 500) throw error;
      this.logFinalizationFailure(stage, error);
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');
    }
  }

  private logFinalizationFailure(stage: string, error: unknown): void {
    const details: Array<Record<string, unknown>> = [];
    const seen = new Set<unknown>();
    let current: unknown = error;

    for (let depth = 0; current && depth < 4 && !seen.has(current); depth += 1) {
      seen.add(current);
      const candidate = current as {
        name?: unknown;
        message?: unknown;
        code?: unknown;
        table?: unknown;
        column?: unknown;
        constraint?: unknown;
        schema?: unknown;
        severity?: unknown;
        routine?: unknown;
        detail?: unknown;
        where?: unknown;
        position?: unknown;
        file?: unknown;
        line?: unknown;
        stack?: unknown;
        cause?: unknown;
        driverError?: unknown;
      };
      const stackFrames = typeof candidate.stack === 'string'
        ? candidate.stack.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('at ')).join('\n')
        : undefined;
      details.push({
        name: typeof candidate.name === 'string' ? candidate.name : 'UnknownError',
        message: typeof candidate.message === 'string' ? this.redactDiagnosticText(candidate.message) : undefined,
        detail: typeof candidate.detail === 'string' ? this.redactDiagnosticText(candidate.detail) : undefined,
        where: typeof candidate.where === 'string' ? this.redactDiagnosticText(candidate.where) : undefined,
        code: typeof candidate.code === 'string' ? candidate.code : undefined,
        severity: typeof candidate.severity === 'string' ? candidate.severity : undefined,
        schema: typeof candidate.schema === 'string' ? candidate.schema : undefined,
        table: typeof candidate.table === 'string' ? candidate.table : undefined,
        column: typeof candidate.column === 'string' ? candidate.column : undefined,
        constraint: typeof candidate.constraint === 'string' ? candidate.constraint : undefined,
        routine: typeof candidate.routine === 'string' ? candidate.routine : undefined,
        position: typeof candidate.position === 'string' ? candidate.position : undefined,
        file: typeof candidate.file === 'string' ? candidate.file : undefined,
        line: typeof candidate.line === 'string' ? candidate.line : undefined,
        stack: stackFrames ? this.redactDiagnosticText(stackFrames).slice(0, 12_000) : undefined,
      });
      current = candidate.driverError ?? candidate.cause;
    }

    const status = error instanceof HttpException ? error.getStatus() : undefined;
    this.logger.error(`Sign-in session finalization failed: ${JSON.stringify({ stage, status, errors: details })}`);
  }

  private redactDiagnosticText(value: string): string {
    return value
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
      .replace(/\+?[0-9][0-9 ()-]{7,}[0-9]/g, '[REDACTED_PHONE]')
      .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
      .replace(/\b(?:access|refresh|pending|action|recovery)?[_ -]?token\s*[:=]\s*["']?[^\s,"'}]+/gi, '[REDACTED_TOKEN]')
      .replace(/\b(?:api[_ -]?key|password|secret|proof)\s*[:=]\s*["']?[^\s,"'}]+/gi, '[REDACTED_CREDENTIAL]')
      .replace(/Key\s+\(([^)]+)\)=\(([^)]*)\)/gi, 'Key ($1)=([REDACTED_VALUE])')
      .replace(/Failing row contains\s*\([^)]*\)/gi, 'Failing row contains ([REDACTED_ROW])')
      .slice(0, 12_000);
  }

  async executeMfa(input: {
    appId: string;
    appSlug: string;
    pendingToken: string;
    method: MfaCompletionInput['method'];
    code?: string;
    challengeId?: string;
    deviceId?: string;
    ipAddress?: string;
    passkey?: MfaCompletionInput['passkey'];
    verificationRateLimited?: boolean;
  }): Promise<FinalizedSession> {
    let stage = 'prepare';
    try {
      const tokenDigest = this.mfaCryptography.digest(input.pendingToken, 'pending-signin-token');
      stage = 'load-pending-sign-in';
      const [pending] = await this.dataSource.query(
        `SELECT p.user_id, p.credential_version, p.identifier_hash
         FROM auth.mfa_pending_signins p
         WHERE p.token_digest = $1 AND p.application_id = $2
           AND p.consumed_at IS NULL AND p.expires_at > now()`,
        [tokenDigest, input.appId],
      );
      if (!pending) throw new BadRequestException('The MFA continuation is invalid, expired, or already used.');

      if (!input.verificationRateLimited) {
        stage = 'check-verification-rate-limit';
        const rate = await this.rateLimits.consume(`mfa-verify:${input.appId}:${pending.user_id}`, 5);
        if (!rate.allowed) throw new MfaThrottledException(rate.retryAfterSeconds);
      }
      const identifierHash = pending.identifier_hash
        ? Buffer.isBuffer(pending.identifier_hash) ? pending.identifier_hash.toString('hex') : String(pending.identifier_hash)
        : digestLoginSubject(String(pending.user_id), process.env.LOGIN_SUBJECT_HMAC_SECRET ?? '');
      stage = 'verify-factor-and-create-session';
      const session = await this.finalize({
        appId: input.appId,
        appSlug: input.appSlug,
        userId: String(pending.user_id),
        credentialVersion: String(pending.credential_version),
        identifierHash,
        ipAddress: input.ipAddress,
        deviceId: input.deviceId,
        staleStateIsConflict: true,
      }, {
        ...input,
        tokenDigest,
      });
      if (!session || 'kind' in session)
        throw new BadRequestException('The MFA continuation is invalid, expired, or already used.');
      return session;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const candidate = error as { name?: unknown; code?: unknown; table?: unknown; column?: unknown; constraint?: unknown; stack?: unknown };
      const stackLocation = typeof candidate?.stack === 'string'
        ? candidate.stack.split('\n').map((line) => line.trim()).find((line) => line.includes(' at '))
        : undefined;
      this.logger.error(`MFA sign-in failed: ${JSON.stringify({
        stage,
        name: typeof candidate?.name === 'string' ? candidate.name : 'UnknownError',
        code: typeof candidate?.code === 'string' ? candidate.code : undefined,
        table: typeof candidate?.table === 'string' ? candidate.table : undefined,
        column: typeof candidate?.column === 'string' ? candidate.column : undefined,
        constraint: typeof candidate?.constraint === 'string' ? candidate.constraint : undefined,
        stackLocation,
      })}`);
      throw new ServiceUnavailableException('MFA sign-in is temporarily unavailable.');
    }
  }

  private async finalize(
    input: SessionFinalizationInput,
    mfaCompletion?: MfaCompletionInput & { tokenDigest: Buffer },
    onStage?: (stage: string) => void,
  ): Promise<SessionFinalizationResult> {
    const setStage = (stage: string) => onStage?.(stage);
    setStage('validate-signing-configuration');
    const loginSecret = process.env.LOGIN_SUBJECT_HMAC_SECRET;
    if (!loginSecret) throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');
    const identifierHash = input.identifierHash ?? digestLoginSubject(input.userId, loginSecret);
    const sessionId = randomUUID();
    const sessionToken = randomBytes(32).toString('base64url');
    const nowDate = new Date();
    const hardExpiry = new Date(nowDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    let result: SessionFinalizationResult = undefined;
    let invalidMfa = false;
    let mfaAttemptsRemaining: number | undefined;

    setStage('start-session-transaction');
    await this.dataSource.transaction(async (tx) => {
      setStage('lock-login-subject');
      await this.loginAttempts.lockSubject(tx, input.appId, identifierHash);
      setStage('check-account-lockout');
      if (await this.loginAttempts.isLocked(tx, input.appId, identifierHash))
        throw new UnauthorizedException('The email, username, or password is incorrect.');

      setStage('lock-application');
      const [app] = await tx.query(
        `SELECT id FROM apps.applications WHERE id = $1 AND slug = $2 AND status = 'active' FOR UPDATE`,
        [input.appId, input.appSlug],
      );
      if (!app) throw new UnauthorizedException('This app could not be found or is currently unavailable.');

      setStage('lock-account-and-configuration');
      const [user] = await tx.query(
        `SELECT users.id, users.name, users.email::text AS email,
                users.login_method, users.login_phone_number,
                users.login_phone_verified_at, users.credential_version,
                users.email_verified_at,
                config.status, config.is_banned, config.ban_expires_at
         FROM identity.users users
         JOIN identity.user_configs config ON config.user_id = users.id
         WHERE users.id = $1 AND users.application_id = $2 AND users.deleted_at IS NULL
         FOR UPDATE OF users, config`,
        [input.userId, input.appId],
      );
      setStage('validate-account-state-and-version');
      if (!user) {
        if (input.staleStateIsConflict)
          throw new ConflictException('The account changed after proof verification. Request a new challenge.');
        throw new UnauthorizedException('The email, username, or password is incorrect.');
      }
      if (String(user.credential_version ?? 0) !== input.credentialVersion) {
        if (input.staleStateIsConflict)
          throw new ConflictException('The account credentials changed after proof verification. Request a new challenge.');
        throw new UnauthorizedException('The email, username, or password is incorrect.');
      }
      const loginMethod = user.login_method === 'phone' ? 'phone' : 'email';
      const loginContact = loginMethod === 'phone' ? user.login_phone_number : user.email;
      const loginContactVerifiedAt = loginMethod === 'phone'
        ? user.login_phone_verified_at
        : user.email_verified_at;
      if (input.expectedLoginContact &&
          (input.expectedLoginContact.method !== loginMethod ||
            String(loginContact ?? '').trim().toLowerCase() !== input.expectedLoginContact.value.trim().toLowerCase()))
        throw new ConflictException('The account sign-in contact changed. Request a new challenge.');
      if (
        user.status !== 'active' ||
        (user.is_banned && (!user.ban_expires_at || new Date(user.ban_expires_at) > nowDate))
      ) {
        if (input.staleStateIsConflict)
          throw new ConflictException('The account is no longer eligible after proof verification.');
        throw new UnauthorizedException('This account is currently unavailable. Contact the app administrator for help.');
      }
      if (!loginContactVerifiedAt && input.staleStateIsConflict)
        throw new ConflictException('The account sign-in contact is no longer verified. Request a new challenge.');

      setStage('check-source-ip-policy');
      if (input.ipAddress)
        await this.securityRules.checkIp(tx, {
          applicationId: input.appId,
          ipAddress: input.ipAddress,
          operation: 'login',
        });

      setStage('check-login-contact-verification');
      if (!loginContactVerifiedAt) {
        const message = loginMethod === 'phone'
          ? 'Verify your phone number before signing in to this app.'
          : 'Verify your email address before signing in to this app.';
        if (loginMethod === 'email' && input.includeEmailVerificationDetails) {
          throw new UnauthorizedException({
            code: 'EMAIL_VERIFICATION_REQUIRED',
            message,
            details: { userId: String(user.id) },
          });
        }
        throw new UnauthorizedException(message);
      }

      setStage('check-device-verification');
      if (input.requireVerifiedDevice) {
        if (!input.deviceId || !await this.devices.isVerified(tx, {
          applicationId: input.appId,
          userId: input.userId,
          deviceId: input.deviceId,
          credentialVersion: input.credentialVersion,
        })) return;
      }

      setStage('check-mfa-requirement');
      let completedMfaMethod: string | null = null;
      if (mfaCompletion) {
        setStage('verify-mfa-continuation');
        const completed = await this.verifyMfaContinuation(tx, input, mfaCompletion);
        if (!completed || 'invalidAttemptsRemaining' in completed) {
          invalidMfa = true;
          if (completed && 'invalidAttemptsRemaining' in completed)
            mfaAttemptsRemaining = completed.invalidAttemptsRemaining;
          return;
        }
        completedMfaMethod = completed.method;
        input.recordPasswordSuccess = completed.recordPasswordSuccess;
        input.identifierHash = completed.identifierHash ?? input.identifierHash;
        input.markDeviceVerified = completed.markDeviceVerified;
        if (!completed.deviceBound) input.deviceId = undefined;
      } else {
        setStage('load-mfa-factors');
        const factors = await tx.query(
          `SELECT method FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2
           ORDER BY CASE method WHEN 'totp' THEN 1 WHEN 'sms' THEN 2 WHEN 'passkey' THEN 3 END
           FOR UPDATE`,
          [input.appId, input.userId],
        ) as Array<{ method: string }>;
        if (factors.length) {
          const [backupCodeCount] = await tx.query(
            `SELECT count(*)::int AS count FROM auth.mfa_backup_codes
             WHERE application_id = $1 AND user_id = $2 AND consumed_at IS NULL`,
            [input.appId, input.userId],
          ) as Array<{ count: number }>;
          setStage('create-mfa-continuation');
          const pendingToken = this.mfaCryptography.generatePendingToken();
          const expiresAt = new Date(nowDate.getTime() + 5 * 60_000);
          const deviceHash = input.deviceId
            ? Buffer.from(this.devices.deviceDigest({
                applicationId: input.appId,
                userId: input.userId,
                deviceId: input.deviceId,
              }), 'hex')
            : null;
          await tx.query(
            `INSERT INTO auth.mfa_pending_signins
               (token_digest, application_id, user_id, credential_version, primary_method,
                identifier_hash, device_hash, mark_device_verified, expires_at)
             VALUES ($1,$2,$3,$4::bigint,$5,$6,$7,$8,$9)`,
            [
              this.mfaCryptography.digest(pendingToken, 'pending-signin-token'),
              input.appId,
              input.userId,
              input.credentialVersion,
              input.markDeviceVerified ? 'device_verification' : input.recordPasswordSuccess ? 'password' : 'passwordless',
              input.identifierHash ?? null,
              deviceHash,
              Boolean(input.markDeviceVerified),
              expiresAt,
            ],
          );
          result = {
            kind: 'mfa-required',
            pendingToken,
            expiresAt: expiresAt.toISOString(),
            methods: [
              ...factors.map((factor) => String(factor.method)),
              ...(Number(backupCodeCount?.count ?? 0) > 0 ? ['backup-code'] : []),
            ],
          };
          return;
        }
      }

      setStage('recognize-and-trust-device');
      let deviceRowId: string | null = null;
      if (input.deviceId) {
        const recognized = await this.devices.recognize(tx, {
          applicationId: input.appId,
          userId: input.userId,
          deviceId: input.deviceId,
        });
        deviceRowId = recognized.deviceId;
        if (input.markDeviceVerified)
          await this.devices.markVerified(tx, {
            applicationId: input.appId,
            userId: input.userId,
            deviceId: input.deviceId,
            credentialVersion: input.credentialVersion,
          });
        if (recognized.isNew)
          await tx.query(
            `INSERT INTO security.security_events(application_id,user_id,event_type,severity,details)
             VALUES ($1,$2,'device.new','info','{}'::jsonb)`,
            [input.appId, input.userId],
          );
      }

      setStage('enforce-session-cap');
      const sessionCap = 3;
      const [{ count }] = await tx.query(
        `SELECT count(*)::int AS count FROM auth.sessions
         WHERE user_id = $1 AND application_id = $2 AND deleted_at IS NULL
           AND revoked_at IS NULL AND expires_at > now() AND hard_expires_at > now()`,
        [input.userId, input.appId],
      );
      const evictedCount = Math.max(0, Number(count) - sessionCap + 1);
      if (evictedCount) {
        const sessions = await tx.query(
          `SELECT id FROM auth.sessions
           WHERE user_id = $1 AND application_id = $2 AND deleted_at IS NULL
             AND revoked_at IS NULL AND expires_at > now() AND hard_expires_at > now()
           ORDER BY COALESCE(last_refreshed_at, created_at) ASC, created_at ASC, id ASC
           LIMIT $3 FOR UPDATE`,
          [input.userId, input.appId, evictedCount],
        ) as Array<{ id: string }>;
        if (sessions.length < evictedCount)
          throw new ConflictException({
            code: 'SESSION_LIMIT_REACHED',
            message: 'The active session list changed. Please try signing in again.',
          });
        for (const session of sessions) {
          await tx.query(
            `UPDATE auth.sessions SET revoked_at = now(), updated_at = now()
             WHERE id = $1 AND application_id = $2 AND deleted_at IS NULL`,
            [session.id, input.appId],
          );
          await this.auditLog.execute(tx, {
            applicationId: input.appId,
            targetUserId: input.userId,
            action: 'session.revoked',
            changes: { sessionId: session.id, reason: 'session_overflow' },
          });
          await this.publishEvent.execute(tx, {
            applicationId: input.appId,
            eventType: 'session.revoked',
            aggregateType: 'session',
            aggregateId: session.id,
            payload: { sessionId: session.id, userId: input.userId, reason: 'session_overflow' },
          });
        }
      }

      const idleExpiry = new Date(Math.min(
        nowDate.getTime() + 7 * 24 * 60 * 60 * 1000,
        hardExpiry.getTime(),
      ));
      const now = Math.floor(Date.now() / 1000);
      const refreshLifetime = Math.max(1, Math.floor((idleExpiry.getTime() - Date.now()) / 1000));
      const accessExpiresAt = now + Math.min(15 * 60, refreshLifetime);
      const claims = { sub: input.userId, aud: input.appSlug, sid: sessionId, iat: now };
      setStage('sign-session-tokens');
      const accessToken = await signAccessToken({
        ...claims, typ: 'access', exp: accessExpiresAt, iss: 'auth-identity-service',
      });
      const refreshToken = await this.jwt.signAsync(
        { ...claims, typ: 'refresh', generation: 0 },
        {
          secret: process.env.JWT_SECRET,
          algorithm: 'HS256',
          expiresIn: refreshLifetime,
          issuer: 'auth-identity-service',
        },
      );

      setStage('insert-session');
      await tx.query(
        `INSERT INTO auth.sessions
           (id, token, user_id, expires_at, ip_address, application_id,
            hard_expires_at, refresh_generation, last_refreshed_at, device_id,
            mfa_method, mfa_verified_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, now(), $8, $9, $10)`,
        [sessionId, sessionToken, input.userId, idleExpiry, normalizeIpAddress(input.ipAddress), input.appId, hardExpiry, deviceRowId,
          completedMfaMethod, completedMfaMethod ? nowDate : null],
      );
      setStage('record-password-success');
      if (input.recordPasswordSuccess)
        await this.loginAttempts.recordSuccess(tx, {
          applicationId: input.appId,
          identifierHash,
          userId: input.userId,
        });
      setStage('write-session-audit');
      await this.auditLog.execute(tx, {
        applicationId: input.appId,
        targetUserId: input.userId,
        action: 'session.created',
        changes: { sessionId },
      });
      setStage('publish-session-created-event');
      await this.publishEvent.execute(tx, {
        applicationId: input.appId,
        eventType: 'session.created',
        aggregateType: 'session',
        aggregateId: sessionId,
        payload: { sessionId, userId: input.userId },
      });
      setStage('update-first-login');
      await tx.query(
        `UPDATE identity.users SET first_login_at = COALESCE(first_login_at, now())
         WHERE id = $1 AND application_id = $2 AND deleted_at IS NULL`,
        [input.userId, input.appId],
      );

      result = Object.assign(new AuthTokenPairResponseDto(), {
        userName: user.name,
        sessionId,
        accessToken,
        refreshToken,
        accessTokenExpiresAt: new Date(accessExpiresAt * 1000).toISOString(),
        refreshTokenExpiresAt: idleExpiry.toISOString(),
      });
      setStage('commit-session-transaction');
    });

    if (invalidMfa) {
      const attemptsRemaining = mfaAttemptsRemaining;
      if (attemptsRemaining === undefined)
        throw new BadRequestException('The MFA continuation is invalid, expired, or already used.');
      throw new BadRequestException({
        message: attemptsRemaining === 0
          ? 'Too many incorrect verification attempts. Please sign in again.'
          : 'The verification code is incorrect or expired. Please try again.',
        code: attemptsRemaining === 0 ? 'MFA_ATTEMPTS_EXHAUSTED' : 'MFA_INVALID_PROOF',
        details: {
          attemptsRemaining: attemptsRemaining ?? 0,
          canRetry: attemptsRemaining !== undefined && attemptsRemaining > 0,
        },
      });
    }
    setStage('complete');
    return result;
  }

  private async verifyMfaContinuation(
    tx: import('typeorm').EntityManager,
    input: SessionFinalizationInput,
    completion: MfaCompletionInput & { tokenDigest: Buffer },
  ): Promise<{
    method: string;
    recordPasswordSuccess: boolean;
    identifierHash?: string;
    markDeviceVerified: boolean;
    deviceBound: boolean;
  } | { invalidAttemptsRemaining: number } | undefined> {
    const [pending] = await tx.query(
      `SELECT id, credential_version, primary_method, identifier_hash, device_hash,
              mark_device_verified, attempt_count, expires_at, consumed_at
       FROM auth.mfa_pending_signins
       WHERE token_digest = $1 AND application_id = $2 AND user_id = $3
       FOR UPDATE`,
      [completion.tokenDigest, input.appId, input.userId],
    );
    if (!pending || pending.consumed_at || new Date(pending.expires_at) <= new Date() ||
        String(pending.credential_version) !== input.credentialVersion)
      return undefined;
    if (Number(pending.attempt_count) >= 5) return { invalidAttemptsRemaining: 0 };

    const bound = pending.device_hash ? Buffer.from(pending.device_hash) : undefined;
    if (bound) {
      if (!completion.deviceId) return this.recordInvalidMfaAttempt(tx, pending);
      let supplied: Buffer;
      try {
        supplied = Buffer.from(this.devices.deviceDigest({
          applicationId: input.appId,
          userId: input.userId,
          deviceId: completion.deviceId,
        }), 'hex');
      } catch {
        return this.recordInvalidMfaAttempt(tx, pending);
      }
      if (!matchesDeviceBinding(supplied, bound))
        return this.recordInvalidMfaAttempt(tx, pending);
    }

    const factors = await tx.query(
      `SELECT method, encrypted_secret, last_accepted_step
       FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 FOR UPDATE`,
      [input.appId, input.userId],
    ) as Array<{ method: string; encrypted_secret: Buffer | null; last_accepted_step: number | null }>;
    const factor = factors.find((candidate) => candidate.method === completion.method);
    if (!factors.length || (completion.method !== 'backup-code' && !factor))
      return this.recordInvalidMfaAttempt(tx, pending);
    let verified = false;
    if (completion.method === 'backup-code' && typeof completion.code === 'string') {
      const consumed = unwrapQueryRows<{ id: string }>(await tx.query(
        `UPDATE auth.mfa_backup_codes SET consumed_at = now()
         WHERE application_id = $1 AND user_id = $2 AND code_digest = $3
           AND consumed_at IS NULL RETURNING id`,
        [input.appId, input.userId, this.mfaCryptography.digest(completion.code, 'backup-code')],
      ));
      verified = consumed.length > 0;
    } else if (completion.method === 'sms') {
      verified = await this.mfaPhone.verifySignInCode(tx, {
        applicationId: input.appId,
        userId: input.userId,
        pendingId: String(pending.id),
        challengeId: completion.challengeId,
        code: completion.code,
      });
    } else if (completion.method === 'passkey') {
      const proof = completion.passkey;
      verified = Boolean(proof?.verified) && await this.mfaPasskey.consumeSignInCeremony(tx, {
        applicationId: input.appId,
        userId: input.userId,
        pendingId: String(pending.id),
        ceremonyId: proof?.ceremonyId,
        credentialId: proof?.credentialId,
        newCounter: proof?.newCounter,
      });
    } else if (completion.method === 'totp' && factor?.method === 'totp' && typeof completion.code === 'string') {
      if (!factor.encrypted_secret)
        throw new ServiceUnavailableException('MFA secret storage is unavailable.');
      const secret = this.mfaCryptography.decryptSecret(factor.encrypted_secret);
      const step = await this.mfaCryptography.matchingTotpStep(secret, completion.code);
      if (step !== undefined && isFreshTotpStep(step, factor.last_accepted_step === null ? null : Number(factor.last_accepted_step))) {
        await tx.query(
          `UPDATE auth.mfa_factors SET last_accepted_step = $3, updated_at = now()
           WHERE application_id = $1 AND user_id = $2 AND method = 'totp'`,
          [input.appId, input.userId, step],
        );
        verified = true;
      }
    }
    if (!verified) return this.recordInvalidMfaAttempt(tx, pending);

    await tx.query(
      `UPDATE auth.mfa_pending_signins SET consumed_at = now() WHERE id = $1`,
      [pending.id],
    );
    return {
      method: completion.method,
      recordPasswordSuccess: pending.primary_method !== 'passwordless',
      identifierHash: pending.identifier_hash
        ? Buffer.isBuffer(pending.identifier_hash) ? pending.identifier_hash.toString('hex') : String(pending.identifier_hash)
        : undefined,
      markDeviceVerified: Boolean(pending.mark_device_verified),
      deviceBound: Boolean(bound),
    };
  }

  private async recordInvalidMfaAttempt(
    tx: import('typeorm').EntityManager,
    pending: Record<string, any>,
  ): Promise<{ invalidAttemptsRemaining: number }> {
    const attempts = Math.min(5, Number(pending.attempt_count) + 1);
    await tx.query(
      `UPDATE auth.mfa_pending_signins
       SET attempt_count = $2::smallint,
           consumed_at = CASE WHEN $2::smallint >= 5 THEN now() ELSE consumed_at END
       WHERE id = $1`,
      [pending.id, attempts],
    );
    return { invalidAttemptsRemaining: Math.max(0, 5 - attempts) };
  }
}
