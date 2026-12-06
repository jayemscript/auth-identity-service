import { ConflictException, HttpException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { randomBytes, randomUUID } from 'node:crypto';
import { AuthTokenPairResponseDto } from '../dtos';
import { signAccessToken } from '../../../common/security/sign-access-token';
import { LoginAttemptsService, SecurityRulesService, UserDevicesService, AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { normalizeIpAddress } from '../../../common/security/normalize-ip-address';
import { digestLoginSubject } from '../../security/services/security-digest';

export interface SessionFinalizationInput {
  appId: string;
  appSlug: string;
  userId: string;
  credentialVersion: string;
  expectedEmail?: string;
  identifierHash?: string;
  ipAddress?: string;
  deviceId?: string;
  recordPasswordSuccess?: boolean;
  requireVerifiedDevice?: boolean;
  markDeviceVerified?: boolean;
  staleStateIsConflict?: boolean;
}

export interface FinalizedSession extends AuthTokenPairResponseDto {
  userName: string;
}

@Injectable()
export class SessionFinalizerService {
  constructor(
    private readonly jwt: JwtService,
    private readonly dataSource: DataSource,
    private readonly securityRules: SecurityRulesService,
    private readonly loginAttempts: LoginAttemptsService,
    private readonly devices: UserDevicesService,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
  ) {}

  async execute(input: SessionFinalizationInput): Promise<FinalizedSession | undefined> {
    try {
      return await this.finalize(input);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');
    }
  }

  private async finalize(input: SessionFinalizationInput): Promise<FinalizedSession | undefined> {
    const loginSecret = process.env.LOGIN_SUBJECT_HMAC_SECRET;
    if (!loginSecret) throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');
    const identifierHash = input.identifierHash ?? digestLoginSubject(input.userId, loginSecret);
    const sessionId = randomUUID();
    const sessionToken = randomBytes(32).toString('base64url');
    const nowDate = new Date();
    const hardExpiry = new Date(nowDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    let result: FinalizedSession | undefined;

    await this.dataSource.transaction(async (tx) => {
      await this.loginAttempts.lockSubject(tx, input.appId, identifierHash);
      if (await this.loginAttempts.isLocked(tx, input.appId, identifierHash))
        throw new UnauthorizedException('The email, username, or password is incorrect.');

      const [app] = await tx.query(
        `SELECT id FROM apps.applications WHERE id = $1 AND slug = $2 AND status = 'active' FOR UPDATE`,
        [input.appId, input.appSlug],
      );
      if (!app) throw new UnauthorizedException('This app could not be found or is currently unavailable.');

      const [user] = await tx.query(
        `SELECT users.id, users.name, users.email::text AS email,
                users.credential_version, users.email_verified_at,
                config.status, config.is_banned, config.ban_expires_at
         FROM identity.users users
         JOIN identity.user_configs config ON config.user_id = users.id
         WHERE users.id = $1 AND users.application_id = $2 AND users.deleted_at IS NULL
         FOR UPDATE OF users, config`,
        [input.userId, input.appId],
      );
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
      if (input.expectedEmail && String(user.email).trim().toLowerCase() !== input.expectedEmail.trim().toLowerCase())
        throw new ConflictException('The account email changed. Request a new challenge.');
      if (
        user.status !== 'active' ||
        (user.is_banned && (!user.ban_expires_at || new Date(user.ban_expires_at) > nowDate))
      ) {
        if (input.staleStateIsConflict)
          throw new ConflictException('The account is no longer eligible after proof verification.');
        throw new UnauthorizedException('This account is currently unavailable. Contact the app administrator for help.');
      }
      if (!user.email_verified_at && input.staleStateIsConflict)
        throw new ConflictException('The account email is no longer verified. Request a new challenge.');
      if (!user.email_verified_at)
        throw new UnauthorizedException('Verify your email address before signing in to this app.');

      if (input.ipAddress)
        await this.securityRules.checkIp(tx, {
          applicationId: input.appId,
          ipAddress: input.ipAddress,
          operation: 'login',
        });

      if (input.requireVerifiedDevice) {
        if (!input.deviceId || !await this.devices.isVerified(tx, {
          applicationId: input.appId,
          userId: input.userId,
          deviceId: input.deviceId,
          credentialVersion: input.credentialVersion,
        })) return;
      }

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

      await tx.query(
        `INSERT INTO auth.sessions
           (id, token, user_id, expires_at, ip_address, application_id,
            hard_expires_at, refresh_generation, last_refreshed_at, device_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, now(), $8)`,
        [sessionId, sessionToken, input.userId, idleExpiry, normalizeIpAddress(input.ipAddress), input.appId, hardExpiry, deviceRowId],
      );
      if (input.recordPasswordSuccess)
        await this.loginAttempts.recordSuccess(tx, {
          applicationId: input.appId,
          identifierHash,
          userId: input.userId,
        });
      await this.auditLog.execute(tx, {
        applicationId: input.appId,
        targetUserId: input.userId,
        action: 'session.created',
        changes: { sessionId },
      });
      await this.publishEvent.execute(tx, {
        applicationId: input.appId,
        eventType: 'session.created',
        aggregateType: 'session',
        aggregateId: sessionId,
        payload: { sessionId, userId: input.userId },
      });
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
    });

    return result;
  }
}
