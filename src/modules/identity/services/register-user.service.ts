import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { auth } from '../../../auth/better-auth';
import { withBetterAuthTransaction } from '../../../common/database';
import { RegistrationResponseDto } from '../dtos';
import { SecurityRulesService, AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';
import { PolicyResolverService } from '../../policies';

export interface RegisterUserInput {
  name: string;
  email: string;
  password: string;
  username?: string;
  phone?: string;
  verifiedEmail?: string;
  source: 'registration';
  applicationId: string;
  ipAddress?: string;
}

function isDuplicateIdentityError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
    body?: { code?: unknown };
    driverError?: { code?: unknown };
    message?: unknown;
  };
  return (
    candidate.code === '23505' ||
    candidate.driverError?.code === '23505' ||
    candidate.status === 409 ||
    candidate.statusCode === 409 ||
    candidate.body?.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' ||
    candidate.body?.code === 'USERNAME_IS_ALREADY_TAKEN' ||
    (typeof candidate.message === 'string' &&
      /email.*already exists|username.*already (exists|taken)/i.test(
        candidate.message,
      ))
  );
}

@Injectable()
export class RegisterUserService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly securityRules: SecurityRulesService,
    private readonly auditLog: AuditLogService,
    private readonly publishEvent: PublishDomainEventService,
    private readonly policyResolver?: PolicyResolverService,
  ) {}

  async execute(input: RegisterUserInput): Promise<RegistrationResponseDto> {
    const manager = this.dataSource.manager;
    const app = await manager.query(
      `SELECT id, slug, status FROM apps.applications WHERE id = $1`,
      [input.applicationId],
    );
    if (!app.length || app[0].status !== 'active')
      throw new ForbiddenException(
        'This app could not be found or is currently unavailable.',
      );
    const policy = this.policyResolver
      ? await this.policyResolver.execute(manager, app[0].id)
      : {};
    const managedEmailVerification = policy['email_verification.mode'] === 'managed';
    if (managedEmailVerification && input.verifiedEmail)
      throw new ForbiddenException(
        'Managed email verification must be completed through a challenge.',
      );
    if (input.ipAddress)
      await this.securityRules.checkIp(manager, { applicationId: app[0].id, ipAddress: input.ipAddress, operation: 'registration' });
    await this.securityRules.checkEmailDomain(manager, { applicationId: app[0].id, email: input.email });
    const verified = input.verifiedEmail?.trim().toLowerCase() === input.email.trim().toLowerCase();
    if (
      policy['email_verification.required'] === true &&
      !managedEmailVerification &&
      !verified
    )
      throw new ForbiddenException(
        'This app requires an externally verified email address during registration.',
      );
    if (input.verifiedEmail && !verified)
      throw new ForbiddenException('The verified email must match the account email address.');

    try {
      const signUp = auth.api.signUpEmail as unknown as (args: {
        body: Record<string, unknown>;
      }) => Promise<{ user: { id: string } }>;
      return await this.dataSource.transaction(async (tx) => {
        const [existing] = await tx.query(
          `SELECT id FROM identity.users
           WHERE lower(email) = $1
             OR ($2::text IS NOT NULL AND lower(username) = $2)
           FOR UPDATE`,
          [input.email.trim().toLowerCase(), input.username?.trim().toLowerCase() ?? null],
        );
        if (existing)
          throw new ConflictException(
            'An account with this email address or username already exists.',
          );

        const created = await withBetterAuthTransaction(tx, () =>
          signUp({
            body: {
              name: input.name.trim(),
              email: input.email.trim().toLowerCase(),
              password: input.password,
              ...(input.phone ? { phoneNumber: input.phone.trim() } : {}),
              ...(input.username
                ? { username: input.username.trim().toLowerCase() }
                : {}),
            },
          }),
        );
        if (verified)
          await tx.query(
            `UPDATE identity.users SET email_verified = true, email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1`,
            [created.user.id],
          );
        await tx.query(
          `INSERT INTO identity.user_configs
             (id, user_id, creation_source, created_by_application_id,
              registration_cleanup_eligible)
           VALUES (gen_random_uuid(), $1, $2, $3, true)`,
          [created.user.id, input.source, app[0].id],
        );
        await tx.query(
          `INSERT INTO identity.user_application_access (id, user_id, application_id, status, grant_source, email_verified_at)
           VALUES (gen_random_uuid(), $1, $2, 'active', $3, CASE WHEN $4 THEN now() ELSE NULL END)`,
          [
            created.user.id,
            app[0].id,
            'registration',
            verified,
          ],
        );
        await this.auditLog.execute(tx, { applicationId: app[0].id, targetUserId: created.user.id, action: 'user.created', changes: { source: input.source } });
        await this.publishEvent.execute(tx, { applicationId: app[0].id, eventType: 'user.created', aggregateType: 'user', aggregateId: created.user.id, payload: { userId: created.user.id, source: input.source } });
        await this.publishEvent.execute(tx, { applicationId: app[0].id, eventType: 'user.app_access.granted', aggregateType: 'user', aggregateId: created.user.id, payload: { userId: created.user.id, source: input.source } });
        return Object.assign(new RegistrationResponseDto(), {
          userId: created.user.id,
        });
      });
    } catch (error) {
      if (error instanceof ConflictException || isDuplicateIdentityError(error))
        throw new ConflictException(
          'An account with this email address or username already exists.',
        );
      throw new UnprocessableEntityException(
        'We could not complete registration. Please check the details and try again.',
        { cause: error },
      );
    }
  }

  async verifyEmail(input: {
    userId: string;
    verifiedEmail: string;
    applicationId: string;
  }): Promise<{ userId: string; appId: string; verifiedAt: Date }> {
    const email = input.verifiedEmail.trim().toLowerCase();
    const [verified] = await this.dataSource.transaction(async (tx) => {
      const [user] = await tx.query(
        `SELECT email::text AS email FROM identity.users
         WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [input.userId],
      );
      if (!user || user.email.trim().toLowerCase() !== email)
        throw new ForbiddenException('No matching active account access was found.');
      const [row] = await tx.query(
        `UPDATE identity.user_application_access access
         SET email_verified_at = COALESCE(access.email_verified_at, now())
         WHERE access.user_id = $1 AND access.application_id = $2
           AND access.status = 'active'
         RETURNING access.user_id, access.application_id, access.email_verified_at`,
        [input.userId, input.applicationId],
      );
      if (!row) throw new ForbiddenException('No matching active account access was found.');
      await tx.query(
        `UPDATE identity.users SET email_verified = true,
           email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
         WHERE id = $1`,
        [input.userId],
      );
      return [row];
    });
    return {
      userId: verified.user_id,
      appId: verified.application_id,
      verifiedAt: verified.email_verified_at,
    };
  }
}
