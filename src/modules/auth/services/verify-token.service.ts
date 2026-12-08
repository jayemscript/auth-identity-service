import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { sessionIsActive } from '../../../common/security';
import { VerifyTokenResponseDto } from '../dtos';
import { verifyAccessToken } from '../../../common/security/verify-access-token';

@Injectable()
export class VerifyTokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly dataSource: DataSource,
  ) {}

  async execute(input: {
    token: string;
    tokenType: 'access' | 'refresh';
    appSlug: string;
    requestIp?: string;
  }): Promise<VerifyTokenResponseDto> {
    let claims: {
      sub: string;
      aud: string;
      sid: string;
      typ: string;
      generation?: number;
      exp?: number;
    };
    try {
      claims = (await verifyAccessToken(
        input.token,
        this.jwt,
        this.dataSource,
      )) as typeof claims;
      if (claims.typ !== input.tokenType || claims.aud !== input.appSlug)
        return Object.assign(new VerifyTokenResponseDto(), { active: false });
    } catch {
      return Object.assign(new VerifyTokenResponseDto(), { active: false });
    }
    if (claims.typ !== input.tokenType || claims.aud !== input.appSlug)
      return { active: false };
    try {
      const [state] = await this.dataSource.query(
        `SELECT s.user_id AS user_id, s.application_id AS application_id, s.expires_at AS idle_expires_at,
          s.hard_expires_at AS hard_expires_at, s.revoked_at AS revoked_at, s.refresh_generation AS refresh_generation,
          a.slug AS app_slug, a.status AS app_status, c.status AS user_status, c.is_banned, c.ban_expires_at,
          CASE WHEN u.login_method = 'phone'
            THEN u.login_phone_verified_at IS NOT NULL
            ELSE u.email_verified_at IS NOT NULL END AS login_contact_verified
         FROM auth.sessions s
         JOIN identity.users u ON u.id = s.user_id AND u.application_id = s.application_id AND u.deleted_at IS NULL
         JOIN apps.applications a ON a.id = s.application_id
         JOIN identity.user_configs c ON c.user_id = s.user_id
         WHERE s.id = $1 AND s.user_id = $2 AND s.deleted_at IS NULL`,
        [claims.sid, claims.sub],
      );
      if (
        !state ||
        state.app_slug !== input.appSlug ||
        state.app_status !== 'active' ||
        state.user_status !== 'active' ||
        !state.login_contact_verified ||
        (state.is_banned &&
          (!state.ban_expires_at ||
            new Date(state.ban_expires_at) > new Date())) ||
        !sessionIsActive({
          revokedAt: state.revoked_at,
          idleExpiresAt: new Date(state.idle_expires_at),
          hardExpiresAt: new Date(state.hard_expires_at),
        }) ||
        (input.tokenType === 'refresh' &&
          claims.generation !== state.refresh_generation)
      )
        return Object.assign(new VerifyTokenResponseDto(), { active: false });
      return Object.assign(new VerifyTokenResponseDto(), {
        active: true,
        userId: claims.sub,
        appId: input.appSlug,
        sessionId: claims.sid,
        expiresAt: claims.exp
          ? new Date(claims.exp * 1000).toISOString()
          : null,
      });
    } catch {
      throw new ServiceUnavailableException(
        'We could not check this session right now. Please try again shortly.',
      );
    }
  }
}
