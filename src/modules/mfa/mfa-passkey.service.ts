import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { randomUUID } from 'node:crypto';
import { MfaCryptographyService } from './mfa-cryptography.service';
import { MfaFactorService } from './mfa-factor.service';
import { AuditLogService } from '../security/services/audit-log.service';
import { RateLimitService } from '../rate-limiter/rate-limit.service';
import { MfaThrottledException } from './mfa-throttled.exception';
import { unwrapQueryRows } from '../../common/database';

type QueryManager = Pick<EntityManager, 'query'>;
type PasskeyAppConfig = { rpId: string; origins: string[] };

@Injectable()
export class MfaPasskeyService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly crypto: MfaCryptographyService,
    private readonly factors: MfaFactorService,
    private readonly auditLog: AuditLogService,
    private readonly rateLimits: RateLimitService,
  ) {}

  async registrationOptions(input: {
    applicationId: string;
    appSlug: string;
    userId: string;
    sessionId: string;
    password: string;
  }) {
    const config = this.requireAppConfig(input.appSlug);
    const ceremonyId = randomUUID();
    const expiresAt = new Date(Date.now() + 5 * 60_000);
    try {
      const options = await this.dataSource.transaction(async (tx) => {
        const account = await this.factors.lockAccountAndVerify(tx, input, input.password);
        const factors = await tx.query(
          `SELECT method FROM auth.mfa_factors WHERE application_id = $1 AND user_id = $2 FOR UPDATE`,
          [input.applicationId, input.userId],
        );
        this.factors.requireRecentSession(account.session, factors.length > 0);
        const credentials = await tx.query(
          `SELECT credential_id, transports FROM auth.mfa_passkey_credentials
           WHERE application_id = $1 AND user_id = $2`,
          [input.applicationId, input.userId],
        ) as Array<{ credential_id: string; transports: string[] }>;
        const generated = await generateRegistrationOptions({
          rpName: input.appSlug,
          rpID: config.rpId,
          userName: account.email,
          userDisplayName: account.email,
          userID: Buffer.from(input.userId, 'utf8'),
          timeout: 5 * 60_000,
          attestationType: 'none',
          authenticatorSelection: {
            residentKey: 'preferred',
            userVerification: 'required',
          },
          excludeCredentials: credentials.map((credential) => ({
            id: credential.credential_id,
            transports: credential.transports ?? [],
          })),
        });
        await tx.query(
          `INSERT INTO auth.mfa_passkey_ceremonies
             (ceremony_id, challenge, application_id, user_id, session_id, operation, credential_version, expires_at)
           VALUES ($1,$2,$3,$4,$5,'enrollment',$6::bigint,$7)`,
          [ceremonyId, generated.challenge, input.applicationId, input.userId, input.sessionId, account.credentialVersion, expiresAt],
        );
        return generated;
      });
      return { ceremonyId, expiresAt: expiresAt.toISOString(), options };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Passkey enrollment is temporarily unavailable.');
    }
  }

  async confirmRegistration(input: {
    applicationId: string;
    appSlug: string;
    userId: string;
    sessionId: string;
    ceremonyId: string;
    response: Record<string, unknown>;
  }) {
    const limit = await this.rateLimits.consume(`mfa-verify:${input.applicationId}:${input.userId}`, 5);
    if (!limit.allowed) throw new MfaThrottledException(limit.retryAfterSeconds);
    const config = this.requireAppConfig(input.appSlug);
    let ceremony: Record<string, any> | undefined;
    try {
      [ceremony] = await this.dataSource.query(
        `SELECT challenge, credential_version, expires_at, consumed_at
         FROM auth.mfa_passkey_ceremonies
         WHERE ceremony_id = $1 AND application_id = $2 AND user_id = $3
           AND session_id = $4 AND operation = 'enrollment'`,
        [input.ceremonyId, input.applicationId, input.userId, input.sessionId],
      );
    } catch {
      throw new ServiceUnavailableException('Passkey enrollment is temporarily unavailable.');
    }
    if (!ceremony || ceremony.consumed_at || new Date(ceremony.expires_at) <= new Date())
      throw new BadRequestException('This passkey ceremony is invalid or expired. Start enrollment again.');

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: input.response as unknown as RegistrationResponseJSON,
        expectedChallenge: String(ceremony.challenge),
        expectedOrigin: config.origins,
        expectedRPID: config.rpId,
        requireUserVerification: true,
      });
    } catch {
      throw new BadRequestException('The passkey response is invalid. Start a new ceremony and try again.');
    }
    if (!verification.verified || !verification.registrationInfo?.userVerified)
      throw new BadRequestException('The passkey could not verify the user. Start a new ceremony and try again.');

    const credential = verification.registrationInfo.credential;
    let backupCodes: string[] = [];
    let signInRequired = false;
    try {
      await this.dataSource.transaction(async (tx) => {
        const [locked] = await tx.query(
          `SELECT ceremony.challenge, ceremony.credential_version, ceremony.expires_at,
                  ceremony.consumed_at, u.credential_version AS current_version,
                  s.revoked_at, s.expires_at AS session_expires_at, s.hard_expires_at,
                  c.status, c.is_banned, c.ban_expires_at, a.status AS app_status
           FROM auth.mfa_passkey_ceremonies ceremony
           JOIN identity.users u ON u.id = ceremony.user_id AND u.application_id = ceremony.application_id
             AND u.deleted_at IS NULL
           JOIN auth.sessions s ON s.id = ceremony.session_id AND s.user_id = u.id AND s.application_id = u.application_id
           JOIN identity.user_configs c ON c.user_id = u.id
           JOIN apps.applications a ON a.id = u.application_id
           WHERE ceremony.ceremony_id = $1 AND ceremony.application_id = $2 AND ceremony.user_id = $3
             AND ceremony.session_id = $4 AND ceremony.operation = 'enrollment'
           FOR UPDATE OF ceremony, u, s, c, a`,
          [input.ceremonyId, input.applicationId, input.userId, input.sessionId],
        );
        if (!locked || locked.consumed_at || new Date(locked.expires_at) <= new Date() || locked.revoked_at ||
            new Date(locked.session_expires_at) <= new Date() || new Date(locked.hard_expires_at) <= new Date() ||
            locked.status !== 'active' || locked.app_status !== 'active' ||
            (locked.is_banned && (!locked.ban_expires_at || new Date(locked.ban_expires_at) > new Date())))
          throw new BadRequestException('This passkey ceremony is invalid or expired. Start enrollment again.');
        if (String(locked.credential_version) !== String(locked.current_version))
          throw new ConflictException('The account credentials changed. Start passkey enrollment again.');

        const credentialId = credential.id;
        const [existingCredential] = await tx.query(
          `SELECT 1 FROM auth.mfa_passkey_credentials WHERE application_id = $1 AND credential_id = $2`,
          [input.applicationId, credentialId],
        );
        if (existingCredential) throw new ConflictException('This passkey is already registered in this app.');
        const [passkeyFactor] = await tx.query(
          `SELECT method FROM auth.mfa_factors
           WHERE application_id = $1 AND user_id = $2 AND method = 'passkey' FOR UPDATE`,
          [input.applicationId, input.userId],
        );
        await tx.query(
          `INSERT INTO auth.mfa_passkey_credentials
             (application_id,user_id,credential_id,public_key,counter,transports,device_type,backed_up)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [input.applicationId, input.userId, credentialId, Buffer.from(credential.publicKey), credential.counter,
            credential.transports ?? [], verification.registrationInfo.credentialDeviceType,
            verification.registrationInfo.credentialBackedUp],
        );
        await tx.query(`UPDATE auth.mfa_passkey_ceremonies SET consumed_at = now() WHERE ceremony_id = $1`, [input.ceremonyId]);
        if (passkeyFactor) {
          await this.auditLog.execute(tx, {
            applicationId: input.applicationId,
            actorUserId: input.userId,
            targetUserId: input.userId,
            action: 'mfa.passkey_added',
            changes: { credentialId: credential.id },
          });
        } else {
          backupCodes = await this.factors.activateFactorInTransaction(tx, {
            applicationId: input.applicationId,
            userId: input.userId,
            method: 'passkey',
          });
          signInRequired = true;
        }
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Passkey enrollment is temporarily unavailable.');
    }
    return { backupCodes, signInRequired };
  }

  async authenticationOptions(input: { applicationId: string; appSlug: string; pendingToken: string }) {
    const config = this.requireAppConfig(input.appSlug);
    const tokenDigest = this.crypto.digest(input.pendingToken, 'pending-signin-token');
    let pending: Record<string, any> | undefined;
    try {
      [pending] = await this.dataSource.query(
        `SELECT p.id, p.user_id, p.credential_version, p.expires_at, u.email::text AS email
         FROM auth.mfa_pending_signins p
         JOIN identity.users u ON u.id = p.user_id AND u.application_id = p.application_id
           AND u.deleted_at IS NULL AND u.credential_version = p.credential_version
         JOIN identity.user_configs c ON c.user_id = u.id AND c.status = 'active'
           AND (NOT c.is_banned OR c.ban_expires_at <= now())
         JOIN apps.applications a ON a.id = p.application_id AND a.status = 'active'
         JOIN auth.mfa_factors f ON f.application_id = p.application_id AND f.user_id = p.user_id AND f.method = 'passkey'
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
      throw new ServiceUnavailableException('Passkey sign-in is temporarily unavailable.');
    }
    if (!pending) throw new BadRequestException('This continuation does not have an active passkey factor.');
    const credentials = await this.dataSource.query(
      `SELECT credential_id, transports FROM auth.mfa_passkey_credentials
       WHERE application_id = $1 AND user_id = $2`,
      [input.applicationId, pending.user_id],
    ) as Array<{ credential_id: string; transports: string[] }>;
    if (!credentials.length) throw new ServiceUnavailableException('No active passkey credential is available.');
    const ceremonyId = randomUUID();
    const expiresAt = new Date(Math.min(Date.now() + 5 * 60_000, new Date(pending.expires_at).getTime()));
    const options = await generateAuthenticationOptions({
      rpID: config.rpId,
      timeout: 5 * 60_000,
      userVerification: 'required',
      allowCredentials: credentials.map((credential) => ({ id: credential.credential_id, transports: credential.transports ?? [] })),
    });
    try {
      await this.dataSource.query(
        `INSERT INTO auth.mfa_passkey_ceremonies
           (ceremony_id,challenge,application_id,user_id,pending_signin_id,operation,credential_version,expires_at)
         VALUES ($1,$2,$3,$4,$5,'authentication',$6::bigint,$7)`,
        [ceremonyId, options.challenge, input.applicationId, pending.user_id, pending.id, pending.credential_version, expiresAt],
      );
    } catch {
      throw new ServiceUnavailableException('Passkey sign-in is temporarily unavailable.');
    }
    return { ceremonyId, expiresAt: expiresAt.toISOString(), options };
  }

  async verifySignInAssertion(input: {
    applicationId: string;
    appSlug: string;
    pendingToken: string;
    ceremonyId: string;
    assertion: Record<string, unknown>;
  }): Promise<{ verified: boolean; credentialId?: string; newCounter?: number; rateLimited?: boolean }> {
    const config = this.requireAppConfig(input.appSlug);
    const tokenDigest = this.crypto.digest(input.pendingToken, 'pending-signin-token');
    const response = input.assertion as unknown as AuthenticationResponseJSON;
    const credentialId = typeof response.id === 'string' ? response.id : '';
    let pendingOwner: Record<string, any> | undefined;
    try {
      [pendingOwner] = await this.dataSource.query(
        `SELECT user_id FROM auth.mfa_pending_signins
         WHERE token_digest = $1 AND application_id = $2 AND consumed_at IS NULL AND expires_at > now()`,
        [tokenDigest, input.applicationId],
      );
    } catch {
      throw new ServiceUnavailableException('Passkey sign-in is temporarily unavailable.');
    }
    if (!pendingOwner) return { verified: false };
    const limit = await this.rateLimits.consume(`mfa-verify:${input.applicationId}:${pendingOwner.user_id}`, 5);
    if (!limit.allowed) throw new MfaThrottledException(limit.retryAfterSeconds);
    let data: Record<string, any> | undefined;
    try {
      [data] = await this.dataSource.query(
        `SELECT p.id AS pending_id, p.user_id, p.credential_version AS pending_version,
                ceremony.challenge, ceremony.expires_at AS ceremony_expires_at, ceremony.consumed_at,
                ceremony.credential_version AS ceremony_version,
                credential.credential_id, credential.public_key, credential.counter, credential.transports
         FROM auth.mfa_pending_signins p
         JOIN identity.users u ON u.id = p.user_id AND u.application_id = p.application_id AND u.deleted_at IS NULL
         JOIN auth.mfa_factors factor ON factor.application_id = p.application_id
           AND factor.user_id = p.user_id AND factor.method = 'passkey'
         JOIN auth.mfa_passkey_ceremonies ceremony ON ceremony.pending_signin_id = p.id
           AND ceremony.application_id = p.application_id AND ceremony.user_id = p.user_id
           AND ceremony.ceremony_id = $3 AND ceremony.operation = 'authentication'
         JOIN auth.mfa_passkey_credentials credential ON credential.application_id = p.application_id
           AND credential.user_id = p.user_id AND credential.credential_id = $4
         WHERE p.token_digest = $1 AND p.application_id = $2 AND p.consumed_at IS NULL AND p.expires_at > now()
           AND u.credential_version = p.credential_version`,
        [tokenDigest, input.applicationId, input.ceremonyId, credentialId],
      );
    } catch {
      throw new ServiceUnavailableException('Passkey sign-in is temporarily unavailable.');
    }
    if (!data || data.consumed_at || new Date(data.ceremony_expires_at) <= new Date() ||
        String(data.pending_version) !== String(data.ceremony_version)) return { verified: false, rateLimited: true };
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: String(data.challenge),
        expectedOrigin: config.origins,
        expectedRPID: config.rpId,
        requireUserVerification: true,
        credential: {
          id: String(data.credential_id),
          publicKey: Buffer.from(data.public_key),
          counter: Number(data.counter),
          transports: data.transports ?? [],
        },
      });
    } catch {
      return { verified: false, rateLimited: true };
    }
    if (!verification.verified || !verification.authenticationInfo.userVerified) return { verified: false, rateLimited: true };
    return {
      verified: true,
      rateLimited: true,
      credentialId: verification.authenticationInfo.credentialID,
      newCounter: verification.authenticationInfo.newCounter,
    };
  }

  async consumeSignInCeremony(
    tx: QueryManager,
    input: { applicationId: string; userId: string; pendingId: string; ceremonyId?: string; credentialId?: string; newCounter?: number },
  ): Promise<boolean> {
    if (!input.ceremonyId || !input.credentialId || input.newCounter === undefined) return false;
    const [ceremony] = await tx.query(
      `SELECT ceremony_id FROM auth.mfa_passkey_ceremonies
       WHERE ceremony_id = $1 AND application_id = $2 AND user_id = $3
         AND pending_signin_id = $4 AND operation = 'authentication'
         AND consumed_at IS NULL AND expires_at > now() FOR UPDATE`,
      [input.ceremonyId, input.applicationId, input.userId, input.pendingId],
    );
    if (!ceremony) return false;
    const updated = unwrapQueryRows<{ id: string }>(await tx.query(
      `UPDATE auth.mfa_passkey_credentials
       SET counter = $4, last_used_at = now()
       WHERE application_id = $1 AND user_id = $2 AND credential_id = $3
         AND ((counter = 0 AND $4::bigint = 0) OR $4::bigint > counter)
       RETURNING id`,
      [input.applicationId, input.userId, input.credentialId, input.newCounter],
    ));
    if (!updated.length) {
      await tx.query(`UPDATE auth.mfa_passkey_ceremonies SET consumed_at = now() WHERE ceremony_id = $1`, [input.ceremonyId]);
      return false;
    }
    await tx.query(`UPDATE auth.mfa_passkey_ceremonies SET consumed_at = now() WHERE ceremony_id = $1`, [input.ceremonyId]);
    return true;
  }

  private requireAppConfig(appSlug: string): PasskeyAppConfig {
    let config: Record<string, PasskeyAppConfig>;
    try {
      config = JSON.parse(process.env.MFA_PASSKEY_APPS_CONFIG ?? '') as Record<string, PasskeyAppConfig>;
    } catch {
      throw new ServiceUnavailableException('Passkey app configuration is unavailable.');
    }
    const app = config?.[appSlug];
    if (!app || typeof app.rpId !== 'string' || !Array.isArray(app.origins) || !app.origins.length ||
        app.origins.some((origin) => typeof origin !== 'string' ||
          (!/^https:\/\/[^/]+$/.test(origin) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))))
      throw new ServiceUnavailableException('Passkey app configuration is unavailable.');
    return app;
  }
}
