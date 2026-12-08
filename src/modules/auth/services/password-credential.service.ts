import {
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { hashPassword, verifyPasswordHash } from '../../../auth/password-hashing';
import { normalizeIdentifier } from '../../../common/security';
import { digestLoginSubject } from '../../security/services/security-digest';
import { LoginAttemptsService, SecurityRulesService } from '../../security';
import { LOGIN_FAILURE_THRESHOLD } from '../../security/services/login-attempts.service';

let dummyPasswordHash: Promise<string> | undefined;

export interface VerifiedPasswordCredential {
  appId: string;
  appSlug: string;
  userId: string;
  loginContact: { method: 'email' | 'phone'; value: string };
  credentialVersion: string;
  identifierHash: string;
  ipAddress?: string;
  deviceId?: string;
}

@Injectable()
export class PasswordCredentialService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly securityRules: SecurityRulesService,
    private readonly loginAttempts: LoginAttemptsService,
  ) {}

  async execute(input: {
    identifier: string;
    password: string;
    appId: string;
    ipAddress?: string;
    deviceId?: string;
  }): Promise<VerifiedPasswordCredential> {
    try {
      return await this.authenticate(input);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');
    }
  }

  private async authenticate(input: {
    identifier: string;
    password: string;
    appId: string;
    ipAddress?: string;
    deviceId?: string;
  }): Promise<VerifiedPasswordCredential> {
    const identifier = normalizeIdentifier(input.identifier);
    const digestSecret = process.env.LOGIN_SUBJECT_HMAC_SECRET;
    if (!digestSecret) throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');

    const [app] = await this.dataSource.query(
      `SELECT id FROM apps.applications WHERE slug = $1 AND status = 'active'`,
      [input.appId.toLowerCase()],
    );
    if (!app) throw new UnauthorizedException('This app could not be found or is currently unavailable.');

    const [user] = await this.dataSource.query(
      `SELECT users.id, users.credential_version, users.login_method,
              users.email::text AS email, users.login_phone_number, users.deleted_at,
              credential.password_hash
       FROM identity.users users
       LEFT JOIN identity.accounts credential
         ON credential.user_id = users.id AND credential.provider_id = 'credential'
       WHERE users.application_id = $1
         AND ((users.login_method = 'email'
               AND (users.email = $2::citext OR users.username = $2::citext))
           OR (users.login_method = 'phone'
               AND (users.login_phone_number = $2 OR users.username = $2::citext)))
       LIMIT 1`,
      [app.id, identifier],
    );

    const identifierHash = digestLoginSubject(user?.id ?? identifier, digestSecret);
    if (input.ipAddress)
      await this.securityRules.checkIp(this.dataSource.manager, {
        applicationId: app.id,
        ipAddress: input.ipAddress,
        operation: 'login',
      });

    const credentialsValid = await this.dataSource.transaction(async (tx) => {
      await this.loginAttempts.lockSubject(tx, app.id, identifierHash);
      if (await this.loginAttempts.isLocked(tx, app.id, identifierHash)) return false;

      let passwordMatches = false;
      try {
        const passwordHash = user?.password_hash ?? await (dummyPasswordHash ??= hashPassword(
          'auth-identity-invalid-login',
        ));
        passwordMatches = await verifyPasswordHash(passwordHash, input.password);
      } catch {
        throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');
      }

      if (!user || !user.password_hash || !passwordMatches) {
        await this.loginAttempts.recordFailure(tx, {
          applicationId: app.id,
          identifierHash,
          userId: user?.id,
          ipAddress: input.ipAddress,
          threshold: LOGIN_FAILURE_THRESHOLD,
        });
        return false;
      }
      return true;
    });

    if (!credentialsValid)
      throw new UnauthorizedException('The email, username, or password is incorrect.');

    if (user.deleted_at) {
      const deletedAt = new Date(user.deleted_at).toISOString();
      throw new ForbiddenException({
        code: 'ACCOUNT_DELETED',
        message: `This account was deleted at ${deletedAt}.`,
        details: { deletedAt },
      });
    }

    const loginMethod = user.login_method === 'phone' ? 'phone' : 'email';
    const loginContactValue = loginMethod === 'phone' ? user.login_phone_number : user.email;
    if (typeof loginContactValue !== 'string' || !loginContactValue)
      throw new ServiceUnavailableException('Sign-in is temporarily unavailable.');

    return {
      appId: app.id,
      appSlug: input.appId.toLowerCase(),
      userId: String(user.id),
      loginContact: {
        method: loginMethod,
        value: String(loginContactValue).trim().toLowerCase(),
      },
      credentialVersion: String(user.credential_version ?? 0),
      identifierHash,
      ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
      ...(input.deviceId ? { deviceId: input.deviceId } : {}),
    };
  }
}
