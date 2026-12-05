import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PolicyResolverService } from '../../policies';
import { RateLimitService } from '../../rate-limiter';
import { CHALLENGE_PURPOSE_REGISTRY } from '../challenge-purpose.registry';
import { resolveRecoveryMode } from '../challenge-rules';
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
    userId?: string;
    email?: string;
    newEmail?: string;
    newUsername?: string;
    method?: ChallengeMethod;
  };
  session?: ChallengeSession;
}

@Injectable()
export class ChallengeIssueService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly policies: PolicyResolverService,
    private readonly otpChallenges: ChallengeOtpRepository,
    private readonly cryptography: ChallengeCryptographyService,
    private readonly store: ChallengeStoreService,
    private readonly rateLimits: RateLimitService,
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
    const policy = await this.policies.execute(this.dataSource.manager, input.appId);
    const definition = CHALLENGE_PURPOSE_REGISTRY[input.purpose];
    if (definition.identityManagementRequired && policy['identity.management'] !== true)
      throw new ForbiddenException('This operation is available only through the designated identity app.');
    if (input.purpose === 'email-verification' && policy['email_verification.mode'] !== 'managed')
      throw new ForbiddenException('Managed email verification is not enabled for this app.');

    const method = input.body.method ?? definition.defaultMethod;
    if (!definition.methods.includes(method))
      throw new BadRequestException(`The ${input.purpose} purpose does not support the ${method} method.`);

    const operation = await this.resolveOperation(input, policy);
    const rateKey = this.cryptography.digest(
      `${input.appId}:${input.purpose}:${operation.userId ?? operation.recipientEmail.toLowerCase()}`,
    );
    const limit = await this.rateLimits.consume(`challenge-issue:${rateKey}`, 5);
    if (!limit.allowed) throw new ChallengeThrottledException(limit.retryAfterSeconds);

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
    policy: Record<string, unknown>,
  ): Promise<ChallengeOperation> {
    const body = input.body;
    let userId: string | null = null;
    let grantId: string | null = null;
    let recipientEmail = '';
    let credentialVersion: string | null = null;
    let sessionId: string | null = null;
    let target: string | null = null;
    let data: Record<string, unknown> = {};
    let decoy = false;

    if (input.purpose === 'email-verification') {
      if (!body.userId) throw new BadRequestException('A userId is required.');
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version,
                access.id AS grant_id
         FROM identity.users u
         JOIN identity.user_application_access access
           ON access.user_id = u.id AND access.application_id = $2 AND access.status = 'active'
         WHERE u.id = $1 AND u.deleted_at IS NULL`,
        [body.userId, input.appId],
      );
      if (!row) throw new ForbiddenException('No active account grant was found for this app.');
      userId = row.user_id; grantId = row.grant_id;
      recipientEmail = String(row.email).toLowerCase();
      credentialVersion = String(row.credential_version);
      target = row.user_id;
    } else if (input.purpose === 'password-reset') {
      const email = this.requiredEmail(body.email);
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version,
                access.id AS grant_id
         FROM identity.users u
         JOIN identity.user_application_access access
           ON access.user_id = u.id AND access.application_id = $2
         JOIN identity.user_configs config ON config.user_id = u.id AND config.status = 'active'
         WHERE lower(u.email::text) = $1 AND u.deleted_at IS NULL
           AND access.status = 'active' AND access.email_verified_at IS NOT NULL
           AND EXISTS (
             SELECT 1 FROM identity.accounts credential
             WHERE credential.user_id = u.id AND credential.provider_id = 'credential'
           )
           AND (NOT config.is_banned OR config.ban_expires_at <= now())`,
        [email, input.appId],
      );
      if (!row || (input.session && input.session.userId !== row.user_id)) decoy = true;
      else {
        userId = row.user_id; grantId = row.grant_id;
        recipientEmail = String(row.email).toLowerCase();
        credentialVersion = String(row.credential_version);
        target = recipientEmail;
      }
      if (decoy) { recipientEmail = email; target = email; }
    } else if (input.purpose === 'email-change') {
      const newEmail = this.requiredEmail(body.newEmail);
      const session = await this.requireRecentSession(input);
      const [collision] = await this.dataSource.query(
        `SELECT id FROM identity.users WHERE lower(email::text) = $1 AND id <> $2 LIMIT 1`,
        [newEmail, session.userId],
      );
      if (collision) throw new ConflictException('That email address is already in use.');
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.credential_version, access.id AS grant_id
         FROM identity.users u JOIN identity.user_application_access access
           ON access.user_id = u.id AND access.application_id = $2 AND access.status = 'active'
         WHERE u.id = $1 AND u.deleted_at IS NULL`,
        [session.userId, input.appId],
      );
      if (!row) throw new ForbiddenException('An active identity app grant is required.');
      userId = row.user_id; grantId = row.grant_id;
      credentialVersion = String(row.credential_version); sessionId = session.sessionId;
      recipientEmail = newEmail; target = newEmail;
      data = { newEmail };
    } else if (input.purpose === 'username-change') {
      const username = this.requiredUsername(body.newUsername);
      const session = await this.requireRecentSession(input);
      const [collision] = await this.dataSource.query(
        `SELECT id FROM identity.users WHERE lower(username) = $1 AND id <> $2 LIMIT 1`,
        [username, session.userId],
      );
      if (collision) throw new ConflictException('That username is already in use.');
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version,
                access.id AS grant_id
         FROM identity.users u JOIN identity.user_application_access access
           ON access.user_id = u.id AND access.application_id = $2 AND access.status = 'active'
         WHERE u.id = $1 AND u.deleted_at IS NULL AND access.email_verified_at IS NOT NULL`,
        [session.userId, input.appId],
      );
      if (!row) throw new ForbiddenException('A verified identity app grant is required.');
      userId = row.user_id; grantId = row.grant_id;
      credentialVersion = String(row.credential_version); sessionId = session.sessionId;
      recipientEmail = String(row.email).toLowerCase(); target = username;
      data = { newUsername: username };
    } else if (input.purpose === 'account-deletion') {
      const session = await this.requireRecentSession(input);
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version,
                access.id AS grant_id
         FROM identity.users u JOIN identity.user_application_access access
           ON access.user_id = u.id AND access.application_id = $2 AND access.status = 'active'
         WHERE u.id = $1 AND u.deleted_at IS NULL AND access.email_verified_at IS NOT NULL`,
        [session.userId, input.appId],
      );
      if (!row) throw new ForbiddenException('A verified identity app grant is required.');
      userId = row.user_id; grantId = row.grant_id;
      credentialVersion = String(row.credential_version); sessionId = session.sessionId;
      recipientEmail = String(row.email).toLowerCase(); target = 'delete-account';
    } else {
      const email = this.requiredEmail(body.email);
      const [row] = await this.dataSource.query(
        `SELECT u.id AS user_id, u.email::text AS email, u.credential_version,
                access.id AS grant_id, access.status AS grant_status,
                access.revocation_reason, u.deleted_at, u.deletion_reason
         FROM identity.users u JOIN identity.user_application_access access
           ON access.user_id = u.id AND access.application_id = $2
         WHERE lower(u.email::text) = $1 AND access.status = 'revoked'
           AND access.revocation_reason = 'account_deleted'
           AND (u.deleted_at IS NULL OR u.deletion_reason = 'user_requested')`,
        [email, input.appId],
      );
      const recoveryMode = row ? resolveRecoveryMode({
        deletedAt: row.deleted_at ?? null,
        deletionReason: row.deletion_reason ?? null,
        grantStatus: row.grant_status,
        revocationReason: row.revocation_reason ?? null,
      }) : undefined;
      if (!row || !recoveryMode ||
        (recoveryMode === 'identity' && policy['account.allow_reregistration'] !== true)) decoy = true;
      else {
        userId = row.user_id; grantId = row.grant_id;
        recipientEmail = String(row.email).toLowerCase();
        credentialVersion = String(row.credential_version);
        target = `${row.user_id}:${row.grant_id}`;
        data = {
          restoreDeletedIdentity: recoveryMode === 'identity',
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
      grantId,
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
       JOIN identity.user_configs config ON config.user_id = user_row.id AND config.status = 'active'
       JOIN identity.user_application_access access
         ON access.user_id = user_row.id AND access.application_id = session.application_id AND access.status = 'active'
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
}
