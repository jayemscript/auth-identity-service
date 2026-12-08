import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../../auth/password-hashing';
import { RegistrationResponseDto } from '../dtos';
import { SecurityRulesService, AuditLogService } from '../../security';
import { PublishDomainEventService } from '../../events/services';

export interface RegisterUserInput {
  name: string;
  email: string;
  password: string;
  username?: string;
  phone?: string;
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
    if (input.ipAddress)
      await this.securityRules.checkIp(manager, { applicationId: app[0].id, ipAddress: input.ipAddress, operation: 'registration' });
    await this.securityRules.checkEmailDomain(manager, { applicationId: app[0].id, email: input.email });

    let passwordHash: string;
    try {
      passwordHash = await hashPassword(input.password);
    } catch {
      throw new ServiceUnavailableException('The password service is temporarily unavailable.');
    }

    try {
      return await this.dataSource.transaction(async (tx) => {
        const [currentApp] = await tx.query(
          `SELECT id FROM apps.applications
           WHERE id = $1 AND status = 'active' FOR UPDATE`,
          [app[0].id],
        );
        if (!currentApp)
          throw new ForbiddenException(
            'This app could not be found or is currently unavailable.',
          );
        const userId = randomUUID();
        const [existing] = await tx.query(
          `SELECT id FROM identity.users
           WHERE application_id = $1
             AND (email = $2::citext
               OR ($3::text IS NOT NULL AND username = $3::citext))
           FOR UPDATE`,
          [currentApp.id, input.email.trim().toLowerCase(), input.username?.trim().toLowerCase() ?? null],
        );
        if (existing)
          throw new ConflictException(
            'An account with this email address or username already exists in this app.',
          );

        await tx.query(
          `INSERT INTO identity.users
             (id, application_id, name, email, username, phone_number,
              email_verified, email_verified_at)
           VALUES ($1, $2, $3, $4, $5, $6, false, NULL)`,
          [
            userId,
            currentApp.id,
            input.name.trim(),
            input.email.trim().toLowerCase(),
            input.username?.trim().toLowerCase() ?? null,
            input.phone?.trim() ?? null,
          ],
        );
        await tx.query(
          `INSERT INTO identity.accounts
             (id, account_id, provider_id, user_id, password_hash)
           VALUES ($1, $2, 'credential', $2, $3)`,
          [randomUUID(), userId, passwordHash],
        );
        await tx.query(
          `INSERT INTO identity.user_configs
             (id, user_id, creation_source, created_by_application_id,
              registration_cleanup_eligible)
           VALUES (gen_random_uuid(), $1, $2, $3, true)`,
          [userId, input.source, currentApp.id],
        );
        await this.auditLog.execute(tx, { applicationId: currentApp.id, targetUserId: userId, action: 'user.created', changes: { source: input.source } });
        await this.publishEvent.execute(tx, { applicationId: currentApp.id, eventType: 'user.created', aggregateType: 'user', aggregateId: userId, payload: { userId, source: input.source } });
        return Object.assign(new RegistrationResponseDto(), {
          userId,
        });
      });
    } catch (error) {
      if (error instanceof ConflictException || isDuplicateIdentityError(error))
        throw new ConflictException(
          'An account with this email address or username already exists in this app.',
        );
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Registration is temporarily unavailable. Please try again shortly.',
        { cause: error },
      );
    }
  }

}
