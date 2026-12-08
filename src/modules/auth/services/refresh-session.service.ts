import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { AuthTokenPairResponseDto } from '../dtos';
import { signAccessToken } from '../../../common/security/sign-access-token';
import { AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { unwrapQueryRows } from '../../../common/database';

@Injectable()
export class RefreshSessionService {
  constructor(
    private readonly jwt: JwtService,
    private readonly dataSource: DataSource,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
  ) {}

  async execute(token: string, appSlug: string, _requestIp?: string): Promise<AuthTokenPairResponseDto> {
    let claims: { sub: string; aud: string; sid: string; typ: string; generation?: number };
    try {
      claims = await this.jwt.verifyAsync(token, {
        secret: process.env.JWT_SECRET,
        algorithms: ['HS256'],
        issuer: 'auth-identity-service',
      });
    } catch {
      throw new UnauthorizedException('This refresh token is invalid or expired. Please sign in again.');
    }
    if (claims.typ !== 'refresh' || claims.aud !== appSlug ||
      !Number.isInteger(claims.generation) || claims.generation! < 0)
      throw new UnauthorizedException('This refresh token is invalid or expired. Please sign in again.');

    const now = new Date();
    const outcome = await this.dataSource.transaction(async (tx) => {
      await tx.query(`SELECT id FROM apps.applications WHERE slug = $1 FOR UPDATE`, [appSlug]);
      const [session] = await tx.query(
        `SELECT s.refresh_generation AS generation, s.expires_at AS "idleExpiry", s.hard_expires_at AS "hardExpiry",
          CASE WHEN u.login_method = 'phone'
            THEN u.login_phone_verified_at IS NOT NULL
            ELSE u.email_verified_at IS NOT NULL END AS login_contact_verified,
          a.id AS application_id, a.slug FROM auth.sessions s
         JOIN identity.users u ON u.id = s.user_id AND u.application_id = s.application_id AND u.deleted_at IS NULL
         JOIN apps.applications a ON a.id = s.application_id
         JOIN identity.user_configs c ON c.user_id = s.user_id AND c.status = 'active'
         WHERE s.id = $1 AND s.user_id = $2 AND s.deleted_at IS NULL
           AND s.revoked_at IS NULL AND a.status = 'active'
           AND (NOT c.is_banned OR c.ban_expires_at <= now())
         FOR UPDATE OF a, c, u, s`,
        [claims.sid, claims.sub],
      );
      if (!session || !session.login_contact_verified || session.slug !== claims.aud || new Date(session.idleExpiry) <= now || new Date(session.hardExpiry) <= now)
        throw new UnauthorizedException('This refresh token is no longer valid. Please sign in again.');

      if (claims.generation! > session.generation)
        throw new UnauthorizedException('This refresh token is no longer valid. Please sign in again.');
      if (claims.generation! < session.generation) {
        const revoked = unwrapQueryRows<{ id: string }>(await tx.query(
          `UPDATE auth.sessions SET revoked_at = now(), updated_at = now()
           WHERE id = $1 AND user_id = $2 AND application_id = $3
             AND deleted_at IS NULL AND revoked_at IS NULL RETURNING id`,
          [claims.sid, claims.sub, session.application_id],
        ));
        if (revoked.length) {
          await this.auditLog.execute(tx, {
            applicationId: session.application_id,
            targetUserId: claims.sub,
            action: 'session.revoked',
            changes: { sessionId: claims.sid, reason: 'refresh_token_reuse' },
          });
          await this.publishEvent.execute(tx, {
            applicationId: session.application_id,
            eventType: 'session.revoked',
            aggregateType: 'session',
            aggregateId: claims.sid,
            payload: { sessionId: claims.sid, userId: claims.sub, reason: 'refresh_token_reuse' },
          });
        }
        return { reused: true as const };
      }

      const idleExpiry = new Date(Math.min(
        now.getTime() + 7 * 24 * 60 * 60_000,
        new Date(session.hardExpiry).getTime(),
      ));
      const generation = session.generation + 1;
      const nowSeconds = Math.floor(now.getTime() / 1000);
      const refreshSeconds = Math.max(1, Math.floor((idleExpiry.getTime() - now.getTime()) / 1000));
      const accessSeconds = Math.min(15 * 60, refreshSeconds);
      const base = { sub: claims.sub, aud: claims.aud, sid: claims.sid, iat: nowSeconds };
      const [accessToken, refreshToken] = await Promise.all([
        signAccessToken({ ...base, typ: 'access', exp: nowSeconds + accessSeconds, iss: 'auth-identity-service' }),
        this.jwt.signAsync({ ...base, typ: 'refresh', generation }, {
          secret: process.env.JWT_SECRET,
          algorithm: 'HS256',
          issuer: 'auth-identity-service',
          expiresIn: refreshSeconds,
        }),
      ]);
      await tx.query(
        `UPDATE auth.sessions
         SET refresh_generation = $1, expires_at = $2, last_refreshed_at = $3
         WHERE id = $4 AND deleted_at IS NULL`,
        [generation, idleExpiry, now, claims.sid],
      );
      return { reused: false as const, idleExpiry, nowSeconds, accessSeconds, accessToken, refreshToken };
    });

    if (outcome.reused)
      throw new UnauthorizedException('This refresh token was already used. Please sign in again.');
    return Object.assign(new AuthTokenPairResponseDto(), {
      sessionId: claims.sid,
      accessToken: outcome.accessToken,
      refreshToken: outcome.refreshToken,
      accessTokenExpiresAt: new Date((outcome.nowSeconds + outcome.accessSeconds) * 1000).toISOString(),
      refreshTokenExpiresAt: outcome.idleExpiry.toISOString(),
    });
  }
}
