import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../../rate-limiter';
import { CHALLENGE_PURPOSE_REGISTRY } from '../challenge-purpose.registry';
import type {
  ChallengeMethod,
  ChallengeOperation,
  ChallengePurpose,
  IssuedChallenge,
} from '../challenge.types';
import { ChallengeThrottledException } from '../challenge-throttled.exception';
import { ChallengeOtpRepository } from '../repositories/challenge-otp.repository';
import { ChallengeCryptographyService } from './challenge-cryptography.service';
import { ChallengeStoreService } from './challenge-store.service';
import { UserDevicesService } from '../../security';

export interface ChallengeSession {
  userId: string;
  sessionId: string;
  appSlug: string;
}

export interface IssueChallengeInput {
  purpose: ChallengePurpose;
  appId: string;
  appSlug: string;
  body: {
    invitationId?: string;
    userId?: string;
    email?: string;
    newEmail?: string;
    newUsername?: string;
    deviceId?: string;
    credentialVersion?: string;
    method?: ChallengeMethod;
  };
  session?: ChallengeSession;
}

@Injectable()
export class ChallengeIssueService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly otpChallenges: ChallengeOtpRepository,
    private readonly cryptography: ChallengeCryptographyService,
    private readonly store: ChallengeStoreService,
    private readonly rateLimits: RateLimitService,
    private readonly devices: UserDevicesService,
  ) {}

  async execute(input: IssueChallengeInput): Promise<IssuedChallenge> {
    try {
      return await this.executeRequest(input);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Challenge issuance is temporarily unavailable.');
    }
  }

  private async executeRequest(input: IssueChallengeInput): Promise<IssuedChallenge> {
    const definition = CHALLENGE_PURPOSE_REGISTRY[input.purpose];

    const method = input.body.method ?? definition.defaultMethod;
    if (!definition.methods.includes(method))
      throw new BadRequestException(`The ${input.purpose} purpose does not support the ${method} method.`);

    const operation = await this.resolveOperation(input);
    const rateSubject = input.purpose === 'passwordless-login' || input.purpose === 'invitation'
      ? operation.recipientEmail.trim().toLowerCase()
      : operation.userId ?? operation.recipientEmail.toLowerCase();
    const rateKey = this.cryptography.digest(`${input.appId}:${input.purpose}:${rateSubject}`);
    const limit = await this.rateLimits.consume(`challenge-issue:${rateKey}`, 5);
    if (!limit.allowed) throw new ChallengeThrottledException(limit.retryAfterSeconds);
    if (typeof operation.data.deletedAt === 'string') {
      throw new ForbiddenException({
        code: 'ACCOUNT_DELETED',
        message: `This account was deleted at ${operation.data.deletedAt}.`,
        details: { deletedAt: operation.data.deletedAt },
      });
    }
    if (operation.data.emailUnverified === true)
      throw new ForbiddenException('Verify your email address before requesting passwordless sign-in.');

    const now = Date.now();
    const expiresAt = now + definition.expirySeconds[method] * 1_000;
    const challengeId = this.cryptography.newChallengeId(method);
    if (operation.decoy) {
      return {
        challengeId,
        method,
        expiresAt: new Date(expiresAt).toISOString(),
        proof: null,
        recipientEmail: null,
      };
    }

    const proof = this.cryptography.newProof(method);
    if (method === 'otp') {
      await this.otpChallenges.replace({
        challengeId,
        operation,
        proofDigest: this.cryptography.digest(proof),
        expiresAt: new Date(expiresAt),
        maxAttempts: definition.maxAttempts,
      });
      this.store.invalidate(operation.appId, operation.purpose, operation.userId);
    } else {
      this.store.issueToken({
        ...operation,
        id: challengeId,
        expiresAt,
        proofDigest: this.cryptography.digest(proof),
        attempts: 0,
        maxAttempts: definition.maxAttempts,
      });
      if (operation.userId)
        await this.otpChallenges.invalidate(operation.appId, operation.purpose, operation.userId);
    }

    return {
      challengeId,
      method,
      expiresAt: new Date(expiresAt).toISOString(),
      proof,
      recipientEmail: operation.recipientEmail,
    };
  }

  private async resolveOperation(
    input: IssueChallengeInput,
  ): Promise<ChallengeOperation> {
    const body = input.body;
    let userId: string | null = null;
    let recipientEmail = '';
    let credentialVersion: string | null = null;
    let sessionId: string | null = null;
    let target: string | null = null;
    let data: Record<string, unknown> = {};
    let decoy = false;

    if (input.purpose === 'invitation') {
      recipientEmail = this.requiredEmail(body.email);
      target = this.requiredInvitationId(body.invitationId);
    } else if (input.purpose === 'passwordless-login') {
      const email = this.requiredEmail(body.email);
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version,
                u.email_verified_at
         FROM identity.users u
         JOIN identity.user_configs config ON config.user_id = u.id
           AND config.status = 'active'
           AND (NOT config.is_banned OR config.ban_expires_at <= now())
         WHERE lower(u.email::text) = $1 AND u.application_id = $2
           AND u.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM security.account_lockouts lockout
             WHERE lockout.application_id = u.application_id AND lockout.user_id = u.id
               AND lockout.unlocked_at IS NULL AND lockout.deleted_at IS NULL
               AND lockout.locked_until > clock_timestamp()
           )`,
        [email, input.appId],
      );
      if (!row) {
        const [deletedUser] = await this.dataSource.query(
          `SELECT u.id AS user_id, u.email::text AS email, u.deleted_at
           FROM identity.users u
           WHERE lower(u.email::text) = $1 AND u.application_id = $2
             AND u.deleted_at IS NOT NULL
           ORDER BY u.deleted_at DESC
           LIMIT 1`,
          [email, input.appId],
        );
        if (!deletedUser) decoy = true;
        else {
          userId = String(deletedUser.user_id);
          recipientEmail = String(deletedUser.email).trim().toLowerCase();
          target = userId;
          data = { deletedAt: new Date(deletedUser.deleted_at).toISOString() };
        }
      }
      else if (!row.email_verified_at) {
        userId = String(row.user_id);
        recipientEmail = String(row.email).trim().toLowerCase();
        target = userId;
        data = { emailUnverified: true };
      }
      else {
        userId = String(row.user_id);
        recipientEmail = String(row.email).trim().toLowerCase();
        credentialVersion = String(row.credential_version);
        target = userId;
        data = { deviceDigest: this.deviceDigest(input.appId, userId, body.deviceId) };
      }
      if (decoy) { recipientEmail = email; target = email; }
    } else if (input.purpose === 'device-verification') {
      if (!body.userId || !body.deviceId || !body.credentialVersion)
        throw new BadRequestException('A userId, deviceId, and credentialVersion are required.');
      const deviceDigest = this.deviceDigest(input.appId, body.userId, body.deviceId);
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version
         FROM identity.users u
         JOIN identity.user_configs config ON config.user_id = u.id
           AND config.status = 'active'
           AND (NOT config.is_banned OR config.ban_expires_at <= now())
         WHERE u.id = $1 AND u.application_id = $2
           AND u.deleted_at IS NULL AND u.email_verified_at IS NOT NULL
           AND u.credential_version = $3::bigint
           AND EXISTS (
             SELECT 1 FROM identity.accounts credential
             WHERE credential.user_id = u.id AND credential.provider_id = 'credential'
           )
           AND NOT EXISTS (
             SELECT 1 FROM security.account_lockouts lockout
             WHERE lockout.application_id = u.application_id AND lockout.user_id = u.id
               AND lockout.unlocked_at IS NULL AND lockout.deleted_at IS NULL
               AND lockout.locked_until > clock_timestamp()
           )`,
        [body.userId, input.appId, body.credentialVersion],
      );
      if (!row) throw new ConflictException('The account changed or became unavailable. Sign in again.');
      userId = String(row.user_id);
      recipientEmail = String(row.email).trim().toLowerCase();
      credentialVersion = String(row.credential_version);
      target = deviceDigest;
      data = { deviceDigest };
    } else if (input.purpose === 'email-verification') {
      if (!body.userId) throw new BadRequestException('A userId is required.');
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version,
                u.email_verified_at
         FROM identity.users u
         WHERE u.id = $1 AND u.application_id = $2 AND u.deleted_at IS NULL`,
        [body.userId, input.appId],
      );
      if (!row) throw new ForbiddenException('No active account was found for this app.');
      if (!row.email)
        throw new ConflictException('This account has no email address to verify.');
      if (row.email_verified_at)
        throw new ConflictException('This email address is already verified.');
      userId = row.user_id;
      recipientEmail = String(row.email).toLowerCase();
      credentialVersion = String(row.credential_version);
      target = row.user_id;
    } else if (input.purpose === 'password-reset') {
      const email = this.requiredEmail(body.email);
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version
         FROM identity.users u
         JOIN identity.user_configs config ON config.user_id = u.id AND config.status = 'active'
         WHERE lower(u.email::text) = $1 AND u.deleted_at IS NULL
           AND u.application_id = $2 AND u.email_verified_at IS NOT NULL
           AND EXISTS (
             SELECT 1 FROM identity.accounts credential
             WHERE credential.user_id = u.id AND credential.provider_id = 'credential'
           )
           AND (NOT config.is_banned OR config.ban_expires_at <= now())`,
        [email, input.appId],
      );
      if (!row || (input.session && input.session.userId !== row.user_id)) decoy = true;
      else {
        userId = row.user_id;
        recipientEmail = String(row.email).toLowerCase();
        credentialVersion = String(row.credential_version);
        sessionId = input.session?.sessionId ?? null;
        target = recipientEmail;
      }
      if (decoy) { recipientEmail = email; target = email; }
    } else if (input.purpose === 'email-change') {
      const newEmail = this.requiredEmail(body.newEmail);
      const session = await this.requireRecentSession(input);
      const [collision] = await this.dataSource.query(
        `SELECT id FROM identity.users
         WHERE application_id = $1 AND lower(email::text) = $2 AND id <> $3 LIMIT 1`,
        [input.appId, newEmail, session.userId],
      );
      if (collision) throw new ConflictException('That email address is already in use.');
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.credential_version
         FROM identity.users u
         WHERE u.id = $1 AND u.application_id = $2 AND u.deleted_at IS NULL
           AND u.email_verified_at IS NOT NULL`,
        [session.userId, input.appId],
      );
      if (!row) throw new ForbiddenException('An active verified account is required.');
      userId = row.user_id;
      credentialVersion = String(row.credential_version); sessionId = session.sessionId;
      recipientEmail = newEmail; target = newEmail;
      data = { newEmail };
    } else if (input.purpose === 'username-change') {
      const username = this.requiredUsername(body.newUsername);
      const session = await this.requireRecentSession(input);
      const [collision] = await this.dataSource.query(
        `SELECT id FROM identity.users
         WHERE application_id = $1 AND lower(username) = $2 AND id <> $3 LIMIT 1`,
        [input.appId, username, session.userId],
      );
      if (collision) throw new ConflictException('That username is already in use.');
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version
         FROM identity.users u
         WHERE u.id = $1 AND u.application_id = $2 AND u.deleted_at IS NULL
           AND u.email_verified_at IS NOT NULL`,
        [session.userId, input.appId],
      );
      if (!row) throw new ForbiddenException('A verified account is required.');
      userId = row.user_id;
      credentialVersion = String(row.credential_version); sessionId = session.sessionId;
      recipientEmail = String(row.email).toLowerCase(); target = username;
      data = { newUsername: username };
    } else if (input.purpose === 'account-deletion') {
      const session = await this.requireRecentSession(input);
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version
         FROM identity.users u
         WHERE u.id = $1 AND u.application_id = $2 AND u.deleted_at IS NULL
           AND u.email_verified_at IS NOT NULL`,
        [session.userId, input.appId],
      );
      if (!row) throw new ForbiddenException('A verified account is required.');
      userId = row.user_id;
      credentialVersion = String(row.credential_version); sessionId = session.sessionId;
      recipientEmail = String(row.email).toLowerCase(); target = 'delete-account';
    } else if (input.purpose === 'account-unlock') {
      const email = this.requiredEmail(body.email);
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version,
                lockout.id AS lockout_id, lockout.locked_until
         FROM identity.users u
         JOIN identity.user_configs config ON config.user_id = u.id
           AND config.status = 'active'
           AND (NOT config.is_banned OR config.ban_expires_at <= now())
         JOIN LATERAL (
           SELECT id, locked_until
           FROM security.account_lockouts
           WHERE application_id = u.application_id AND user_id = u.id
             AND unlocked_at IS NULL AND deleted_at IS NULL AND locked_until > clock_timestamp()
           ORDER BY created_at DESC, id DESC
           LIMIT 1
         ) lockout ON true
         WHERE lower(u.email::text) = $1 AND u.application_id = $2
           AND u.deleted_at IS NULL AND u.email_verified_at IS NOT NULL
           AND EXISTS (
             SELECT 1 FROM identity.accounts credential
             WHERE credential.user_id = u.id AND credential.provider_id = 'credential'
           )`,
        [email, input.appId],
      );
      if (!row) decoy = true;
      else {
        userId = row.user_id;
        recipientEmail = String(row.email).toLowerCase();
        credentialVersion = String(row.credential_version);
        target = String(row.lockout_id);
        data = {
          lockoutId: String(row.lockout_id),
          lockedUntil: new Date(row.locked_until).toISOString(),
        };
      }
      if (decoy) { recipientEmail = email; target = email; }
    } else {
      const email = this.requiredEmail(body.email);
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version,
                u.deleted_at, u.deletion_reason
         FROM identity.users u
         WHERE lower(u.email::text) = $1 AND u.application_id = $2
           AND u.deleted_at IS NOT NULL AND u.deletion_reason = 'user_requested'`,
        [email, input.appId],
      );
      if (!row) decoy = true;
      else {
        userId = row.user_id;
        recipientEmail = String(row.email).toLowerCase();
        credentialVersion = String(row.credential_version);
        target = row.user_id;
        data = {
          restoreDeletedIdentity: true,
          email: String(row.email).toLowerCase(),
        };
      }
      if (decoy) { recipientEmail = email; target = email; }
    }

    if (!recipientEmail) throw new ServiceUnavailableException('Challenge recipient could not be resolved.');
    return {
      purpose: input.purpose,
      appId: input.appId,
      userId,
      recipientEmail,
      credentialVersion,
      sessionId,
      target,
      data,
      decoy,
    };
  }

  private async requireRecentSession(input: IssueChallengeInput): Promise<ChallengeSession> {
    const session = input.session;
    if (!session || session.appSlug !== input.appSlug)
      throw new ForbiddenException('A recent identity app session is required.');
    const [valid] = await this.dataSource.query(
      `SELECT session.id FROM auth.sessions session
       JOIN identity.users user_row ON user_row.id = session.user_id AND user_row.deleted_at IS NULL
         AND user_row.application_id = session.application_id
       JOIN identity.user_configs config ON config.user_id = user_row.id AND config.status = 'active'
       WHERE session.id = $1 AND session.user_id = $2 AND session.application_id = $3
         AND session.revoked_at IS NULL AND session.deleted_at IS NULL
         AND session.expires_at > now() AND session.hard_expires_at > now()
         AND session.created_at >= now() - interval '10 minutes'
         AND (NOT config.is_banned OR config.ban_expires_at <= now())`,
      [session.sessionId, session.userId, input.appId],
    );
    if (!valid) throw new ForbiddenException('A recent identity app session is required.');
    return session;
  }

  private requiredEmail(value?: string): string {
    const email = value?.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new BadRequestException('A valid email address is required.');
    return email;
  }

  private requiredUsername(value?: string): string {
    const username = value?.trim().toLowerCase();
    if (!username || !/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username))
      throw new BadRequestException('A valid username is required.');
    return username;
  }

  private requiredInvitationId(value?: string): string {
    const invitationId = value?.trim();
    if (!invitationId || invitationId.length > 128 || !/^[A-Za-z0-9_][A-Za-z0-9._:-]*$/.test(invitationId))
      throw new BadRequestException('A valid invitationId is required.');
    return invitationId;
  }

  private deviceDigest(applicationId: string, userId: string, deviceId?: string): string | null {
    if (deviceId === undefined) return null;
    try {
      return this.devices.deviceDigest({ applicationId, userId, deviceId });
    } catch (error) {
      if (error instanceof RangeError) throw new BadRequestException('The deviceId is invalid.');
      throw error;
    }
  }
}
