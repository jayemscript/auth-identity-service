import {
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { randomBytes, randomUUID } from 'node:crypto';
import { hashPassword, verifyPasswordHash } from '../../../auth/password-hashing';
import { normalizeIdentifier } from '../../../common/security';
import { signAccessToken } from '../../../common/security/sign-access-token';
import { AuthTokenPairResponseDto } from '../dtos';
import { SecurityRulesService, LoginAttemptsService, UserDevicesService, AuditLogService, digestLoginSubject } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { normalizeIpAddress } from '../../../common/security/normalize-ip-address';
import { LOGIN_FAILURE_THRESHOLD } from '../../security/services/login-attempts.service';

let dummyPasswordHash: Promise<string> | undefined;

export interface LoginExecutionResult extends AuthTokenPairResponseDto {
  userName: string;
}

@Injectable()
export class LoginService {
  constructor(
    private readonly jwt: JwtService,
    private readonly dataSource: DataSource,
    private readonly securityRules: SecurityRulesService,
    private readonly loginAttempts: LoginAttemptsService,
    private readonly devices: UserDevicesService,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
  ) {}

  async execute(input: {
    identifier: string;
    password: string;
    appId: string;
    ipAddress?: string;
    deviceId?: string;
  }): Promise<LoginExecutionResult> {
    const appSlug = input.appId;
    const identifier = normalizeIdentifier(input.identifier);
    const digestSecret = process.env.LOGIN_SUBJECT_HMAC_SECRET;
    if (!digestSecret) throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');
    const [appRow] = await this.dataSource.query(
      `SELECT id FROM apps.applications WHERE slug = $1 AND status = 'active'`, [appSlug],
    );
    if (!appRow) throw new UnauthorizedException('This app could not be found or is currently unavailable.');
    const [knownUser] = await this.dataSource.query(
      `SELECT users.id, users.credential_version, users.name,
              users.email_verified_at, users.deleted_at, credential.password_hash
       FROM identity.users users
       LEFT JOIN identity.accounts credential
         ON credential.user_id = users.id AND credential.provider_id = 'credential'
       WHERE users.application_id = $1
         AND (users.email = $2::citext OR users.username = $2::citext)
       LIMIT 1`,
      [appRow.id, identifier],
    );
    const subject = knownUser?.id ?? identifier;
    const credentialVersionAtPasswordCheck = knownUser
      ? String(knownUser.credential_version ?? 0)
      : null;
    const identifierHash = digestLoginSubject(subject, digestSecret);
    if (input.ipAddress)
      await this.securityRules.checkIp(this.dataSource.manager, { applicationId: appRow.id, ipAddress: input.ipAddress, operation: 'login' });
    const credentialsValid = await this.dataSource.transaction(async (tx) => {
      await this.loginAttempts.lockSubject(tx, appRow.id, identifierHash);
      if (await this.loginAttempts.isLocked(tx, appRow.id, identifierHash))
        return false;

      let passwordMatches = false;
      try {
        const passwordHash = knownUser?.password_hash ?? await (dummyPasswordHash ??= hashPassword(
          'auth-identity-invalid-login',
        ));
        passwordMatches = await verifyPasswordHash(passwordHash, input.password);
      } catch {
        throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');
      }

      if (!knownUser || !knownUser.password_hash || !passwordMatches) {
        await this.loginAttempts.recordFailure(tx, {
          applicationId: appRow.id,
          identifierHash,
          userId: knownUser?.id,
          ipAddress: input.ipAddress,
          threshold: LOGIN_FAILURE_THRESHOLD,
        });
        return false;
      }
      return true;
    });

    if (!credentialsValid)
      throw new UnauthorizedException('The email, username, or password is incorrect.');

    if (knownUser.deleted_at) {
      const deletedAt = new Date(knownUser.deleted_at).toISOString();
      throw new ForbiddenException({
        code: 'ACCOUNT_DELETED',
        message: `This account was deleted at ${deletedAt}.`,
        details: { deletedAt },
      });
    }

    const sessionId = randomUUID();
    const sessionToken = randomBytes(32).toString('base64url');

    const nowDate = new Date();
    const hardExpiry = new Date(nowDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    let tokenPair: LoginExecutionResult | undefined;
    let deviceId: string | null = null;
    await this.dataSource.transaction(async (tx) => {
      await this.loginAttempts.lockSubject(tx, appRow.id, identifierHash);
      if (await this.loginAttempts.isLocked(tx, appRow.id, identifierHash))
        throw new UnauthorizedException('The email, username, or password is incorrect.');
      const [app] = await tx.query(
        `SELECT id FROM apps.applications WHERE slug = $1 AND status = 'active' FOR UPDATE`,
        [input.appId],
      );
      if (!app)
        throw new UnauthorizedException(
          'This app could not be found or is currently unavailable.',
        );
      const [activeUser] = await tx.query(
        `SELECT users.id, users.credential_version, users.name,
                users.email_verified_at, config.status, config.is_banned,
                config.ban_expires_at
         FROM identity.users users
         JOIN identity.user_configs config ON config.user_id = users.id
         WHERE users.id = $1 AND users.application_id = $2
           AND users.deleted_at IS NULL
         FOR UPDATE OF users, config`,
        [knownUser.id, app.id],
      );
      if (!activeUser)
        throw new UnauthorizedException('The email, username, or password is incorrect.');
      if (String(activeUser.credential_version ?? 0) !== credentialVersionAtPasswordCheck)
        throw new UnauthorizedException('The email, username, or password is incorrect.');
      if (
        activeUser.status !== 'active' ||
        (activeUser.is_banned &&
          (!activeUser.ban_expires_at || new Date(activeUser.ban_expires_at) > nowDate))
      )
        throw new UnauthorizedException(
          'This account is currently unavailable. Contact the app administrator for help.',
        );
      if (!activeUser.email_verified_at)
        throw new UnauthorizedException('Verify your email address before signing in to this app.');

      const loginIp = normalizeIpAddress(input.ipAddress);
      await this.loginAttempts.recordSuccess(tx, { applicationId: app.id, identifierHash, userId: activeUser.id });
      if (input.deviceId) {
        const recognized = await this.devices.recognize(tx, { applicationId: app.id, userId: activeUser.id, deviceId: input.deviceId });
        deviceId = recognized.deviceId;
        if (recognized.isNew)
          await tx.query(`INSERT INTO security.security_events(application_id,user_id,event_type,severity,details) VALUES ($1,$2,'device.new','info','{}'::jsonb)`, [app.id, activeUser.id]);
      }

      const sessionCap = 3;
      const [{ count }] = await tx.query(
        `SELECT count(*)::int AS count FROM auth.sessions
         WHERE user_id = $1 AND application_id = $2 AND deleted_at IS NULL
           AND revoked_at IS NULL AND expires_at > now() AND hard_expires_at > now()`,
        [activeUser.id, app.id],
      );
      const evictedCount = Math.max(0, Number(count) - sessionCap + 1);
      if (evictedCount) {
        const sessions = await tx.query(
          `SELECT id FROM auth.sessions
           WHERE user_id = $1 AND application_id = $2 AND deleted_at IS NULL
             AND revoked_at IS NULL AND expires_at > now() AND hard_expires_at > now()
           ORDER BY COALESCE(last_refreshed_at, created_at) ASC, created_at ASC, id ASC
           LIMIT $3 FOR UPDATE`,
          [activeUser.id, app.id, evictedCount],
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
            [session.id, app.id],
          );
          await this.auditLog.execute(tx, {
            applicationId: app.id,
            targetUserId: activeUser.id,
            action: 'session.revoked',
            changes: { sessionId: session.id, reason: 'session_overflow' },
          });
          await this.publishEvent.execute(tx, {
            applicationId: app.id,
            eventType: 'session.revoked',
            aggregateType: 'session',
            aggregateId: session.id,
            payload: { sessionId: session.id, userId: activeUser.id, reason: 'session_overflow' },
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
      const claims = { sub: activeUser.id, aud: appSlug, sid: sessionId, iat: now };
      const accessToken = await signAccessToken({ ...claims, typ: 'access', exp: accessExpiresAt, iss: 'auth-identity-service' });
      const refreshToken = await this.jwt.signAsync({ ...claims, typ: 'refresh', generation: 0 }, {
        secret: process.env.JWT_SECRET,
        algorithm: 'HS256',
        expiresIn: refreshLifetime,
        issuer: 'auth-identity-service',
      });
      await tx.query(
        `INSERT INTO auth.sessions
           (id, token, user_id, expires_at, ip_address, application_id,
            hard_expires_at, refresh_generation, last_refreshed_at, device_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, now(), $8)`,
        [sessionId, sessionToken, activeUser.id, idleExpiry, loginIp, app.id, hardExpiry, deviceId],
      );
      await this.auditLog.execute(tx, { applicationId: app.id, targetUserId: activeUser.id, action: 'session.created', changes: { sessionId } });
      await this.publishEvent.execute(tx, { applicationId: app.id, eventType: 'session.created', aggregateType: 'session', aggregateId: sessionId, payload: { sessionId, userId: activeUser.id } });
      await tx.query(
        `UPDATE identity.users SET first_login_at = COALESCE(first_login_at, now())
         WHERE id = $1 AND application_id = $2 AND deleted_at IS NULL`,
        [activeUser.id, app.id],
      );
      tokenPair = Object.assign(new AuthTokenPairResponseDto(), {
        userName: activeUser.name,
        sessionId,
        accessToken,
        refreshToken,
        accessTokenExpiresAt: new Date(accessExpiresAt * 1000).toISOString(),
        refreshTokenExpiresAt: idleExpiry.toISOString(),
      });
    });

    return tokenPair!;
  }
}
