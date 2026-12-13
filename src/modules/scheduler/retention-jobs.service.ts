import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { EntityManager } from 'typeorm';
import { ScheduledJobRunner, ScheduledJobResult } from './scheduled-job-runner.service';

const BATCH_SIZE = 500;
const MAX_BATCHES_PER_RUN = 20;

const DELETE_EXPIRED_OTP_CHALLENGES = `
  WITH expired AS (
    SELECT challenge_id
    FROM challenges.otp_challenges
    WHERE expires_at < now()
    ORDER BY expires_at, challenge_id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM challenges.otp_challenges otp
    USING expired
    WHERE otp.challenge_id = expired.challenge_id
    RETURNING 1
  )
  SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_EXPIRED_PHONE_REGISTRATION_CHALLENGES = `
  WITH expired AS (
    SELECT challenge_id
    FROM auth.phone_registration_challenges
    WHERE expires_at < now() OR consumed_at < now() - interval '1 day'
    ORDER BY expires_at, challenge_id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM auth.phone_registration_challenges challenge
    USING expired
    WHERE challenge.challenge_id = expired.challenge_id
    RETURNING 1
  )
  SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_EXPIRED_MFA_ENROLLMENTS = `
  WITH expired AS (
    SELECT enrollment_id FROM auth.mfa_enrollments
    WHERE expires_at < now()
    ORDER BY expires_at, enrollment_id
    LIMIT $1 FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM auth.mfa_enrollments enrollment
    USING expired WHERE enrollment.enrollment_id = expired.enrollment_id
    RETURNING 1
  ) SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_EXPIRED_MFA_RECOVERY_ENROLLMENTS = `
  WITH expired AS (
    SELECT id FROM auth.mfa_recovery_enrollments
    WHERE expires_at < now()
    ORDER BY expires_at, id
    LIMIT $1 FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM auth.mfa_recovery_enrollments enrollment
    USING expired WHERE enrollment.id = expired.id
    RETURNING 1
  ) SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_EXPIRED_MFA_PENDING_SIGNINS = `
  WITH expired AS (
    SELECT id FROM auth.mfa_pending_signins
    WHERE expires_at < now() OR consumed_at < now() - interval '1 day'
    ORDER BY expires_at, id
    LIMIT $1 FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM auth.mfa_pending_signins pending
    USING expired WHERE pending.id = expired.id
    RETURNING 1
  ) SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_EXPIRED_MFA_PHONE_CHALLENGES = `
  WITH expired AS (
    SELECT id FROM auth.mfa_phone_challenges
    WHERE expires_at < now() OR consumed_at < now() - interval '1 day'
    ORDER BY expires_at, id
    LIMIT $1 FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM auth.mfa_phone_challenges challenge
    USING expired WHERE challenge.id = expired.id
    RETURNING 1
  ) SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_EXPIRED_MFA_PASSKEY_CEREMONIES = `
  WITH expired AS (
    SELECT ceremony_id FROM auth.mfa_passkey_ceremonies
    WHERE expires_at < now() OR consumed_at < now() - interval '1 day'
    ORDER BY expires_at, ceremony_id
    LIMIT $1 FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM auth.mfa_passkey_ceremonies ceremony
    USING expired WHERE ceremony.ceremony_id = expired.ceremony_id
    RETURNING 1
  ) SELECT count(*)::int AS deleted_count FROM deleted`;

const ARCHIVE_EXPIRED_SESSIONS = `
  WITH selected AS (
    SELECT id
    FROM auth.sessions
    WHERE deleted_at IS NULL
      AND LEAST(expires_at, hard_expires_at, revoked_at) < now() - interval '30 days'
    ORDER BY LEAST(expires_at, hard_expires_at, revoked_at), id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), archived AS (
    UPDATE auth.sessions sessions
    SET deleted_at = now()
    FROM selected
    WHERE sessions.id = selected.id AND sessions.deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::int AS archived_count FROM archived`;

const ARCHIVE_OLD_LOGIN_ATTEMPTS = `
  WITH selected AS (
    SELECT id
    FROM security.login_attempts
    WHERE deleted_at IS NULL
      AND attempted_at < now() - interval '30 days'
    ORDER BY attempted_at, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), archived AS (
    UPDATE security.login_attempts attempts
    SET deleted_at = now()
    FROM selected
    WHERE attempts.id = selected.id AND attempts.deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::int AS archived_count FROM archived`;

const ARCHIVE_OLD_LOCKOUTS = `
  WITH selected AS (
    SELECT id
    FROM security.account_lockouts
    WHERE deleted_at IS NULL
      AND locked_until < now() - interval '30 days'
    ORDER BY locked_until, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), archived AS (
    UPDATE security.account_lockouts lockouts
    SET deleted_at = now()
    FROM selected
    WHERE lockouts.id = selected.id AND lockouts.deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::int AS archived_count FROM archived`;

const ARCHIVE_OLD_SECURITY_EVENTS = `
  WITH selected AS (
    SELECT id
    FROM security.security_events
    WHERE deleted_at IS NULL
      AND created_at < now() - interval '90 days'
    ORDER BY created_at, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), archived AS (
    UPDATE security.security_events events
    SET deleted_at = now()
    FROM selected
    WHERE events.id = selected.id AND events.deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::int AS archived_count FROM archived`;

const ARCHIVE_OLD_AUDIT_LOGS = `
  WITH selected AS (
    SELECT id
    FROM security.audit_logs
    WHERE deleted_at IS NULL
      AND created_at < now() - interval '365 days'
    ORDER BY created_at, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), archived AS (
    UPDATE security.audit_logs logs
    SET deleted_at = now()
    FROM selected
    WHERE logs.id = selected.id AND logs.deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::int AS archived_count FROM archived`;

const ARCHIVE_TERMINAL_WEBHOOK_DELIVERIES = `
  WITH selected AS (
    SELECT id
    FROM events.webhook_deliveries
    WHERE status IN ('delivered', 'dead')
      AND deleted_at IS NULL
      AND finished_at < now() - interval '90 days'
    ORDER BY finished_at, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), archived AS (
    UPDATE events.webhook_deliveries deliveries
    SET deleted_at = now()
    FROM selected
    WHERE deliveries.id = selected.id AND deliveries.deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::int AS archived_count FROM archived`;

const ARCHIVE_OLD_DOMAIN_EVENTS_WITH_ARCHIVED_DELIVERIES = `
  WITH selected AS (
    SELECT event.application_id, event.id
    FROM events.domain_events event
    WHERE event.deleted_at IS NULL
      AND event.created_at < now() - interval '90 days'
      AND NOT EXISTS (
        SELECT 1
        FROM events.webhook_deliveries delivery
        WHERE delivery.application_id = event.application_id
          AND delivery.event_id = event.id
          AND delivery.deleted_at IS NULL
      )
    ORDER BY event.created_at, event.id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), archived AS (
    UPDATE events.domain_events events
    SET deleted_at = now()
    FROM selected
    WHERE events.application_id = selected.application_id
      AND events.id = selected.id
      AND events.deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::int AS archived_count FROM archived`;

const ARCHIVE_NEVER_USED_REGISTRATIONS = `
  WITH selected AS (
    SELECT users.id
    FROM identity.users users
    JOIN identity.user_configs configs ON configs.user_id = users.id
    WHERE configs.registration_cleanup_eligible
      AND users.created_at <= now() - interval '1 year'
      AND users.first_login_at IS NULL
      AND users.deleted_at IS NULL
    ORDER BY users.created_at, users.id
    LIMIT $1
    FOR UPDATE OF users SKIP LOCKED
  ), archived AS (
    UPDATE identity.users users
    SET deleted_at = now(), deletion_reason = 'registration_cleanup'
    FROM selected
    WHERE users.id = selected.id AND users.deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*)::int AS archived_count FROM archived`;

@Injectable()
export class RetentionJobsService {
  constructor(private readonly jobs: ScheduledJobRunner) {}

  @Cron('10 * * * *', {
    name: 'cleanup-expired-sessions',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  cleanupSessions(): Promise<void> {
    return this.jobs.run('cleanup-expired-sessions', async (manager) => ({
      sessionsArchived: await this.archiveInBatches(manager, ARCHIVE_EXPIRED_SESSIONS),
    }));
  }

  @Cron('50 * * * *', {
    name: 'cleanup-expired-challenge-otps',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  cleanupExpiredChallengeOtps(): Promise<void> {
    return this.jobs.run('cleanup-expired-challenge-otps', async (manager) => ({
      expiredOtpChallengesDeleted: await this.archiveInBatches(
        manager,
        DELETE_EXPIRED_OTP_CHALLENGES,
      ),
    }));
  }

  @Cron('52 * * * *', {
    name: 'cleanup-expired-phone-registration-challenges',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  cleanupExpiredPhoneRegistrationChallenges(): Promise<void> {
    return this.jobs.run('cleanup-expired-phone-registration-challenges', async (manager) => ({
      expiredPhoneRegistrationChallengesDeleted: await this.archiveInBatches(
        manager,
        DELETE_EXPIRED_PHONE_REGISTRATION_CHALLENGES,
      ),
    }));
  }

  @Cron('55 * * * *', {
    name: 'cleanup-expired-mfa-state',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  cleanupExpiredMfaState(): Promise<void> {
    return this.jobs.run('cleanup-expired-mfa-state', async (manager) => ({
      expiredMfaEnrollmentsDeleted: await this.archiveInBatches(manager, DELETE_EXPIRED_MFA_ENROLLMENTS),
      expiredMfaRecoveryEnrollmentsDeleted: await this.archiveInBatches(manager, DELETE_EXPIRED_MFA_RECOVERY_ENROLLMENTS),
      expiredMfaPendingSigninsDeleted: await this.archiveInBatches(manager, DELETE_EXPIRED_MFA_PENDING_SIGNINS),
      expiredMfaPhoneChallengesDeleted: await this.archiveInBatches(manager, DELETE_EXPIRED_MFA_PHONE_CHALLENGES),
      expiredMfaPasskeyCeremoniesDeleted: await this.archiveInBatches(manager, DELETE_EXPIRED_MFA_PASSKEY_CEREMONIES),
    }));
  }

  @Cron('20 * * * *', {
    name: 'cleanup-security-history',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  cleanupSecurityHistory(): Promise<void> {
    return this.jobs.run('cleanup-security-history', async (manager) => ({
      loginAttemptsArchived: await this.archiveInBatches(
        manager,
        ARCHIVE_OLD_LOGIN_ATTEMPTS,
      ),
      expiredLockoutsArchived: await this.archiveInBatches(manager, ARCHIVE_OLD_LOCKOUTS),
      securityEventsArchived: await this.archiveInBatches(
        manager,
        ARCHIVE_OLD_SECURITY_EVENTS,
      ),
      auditLogsArchived: await this.archiveAuditLogsInBatches(manager),
    }));
  }

  @Cron('30 * * * *', {
    name: 'cleanup-domain-events',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  cleanupEvents(): Promise<void> {
    return this.jobs.run('cleanup-domain-events', async (manager) => ({
      webhookDeliveriesArchived: await this.archiveInBatches(
        manager,
        ARCHIVE_TERMINAL_WEBHOOK_DELIVERIES,
      ),
      domainEventsArchived: await this.archiveInBatches(
        manager,
        ARCHIVE_OLD_DOMAIN_EVENTS_WITH_ARCHIVED_DELIVERIES,
      ),
    }));
  }

  @Cron('40 0 * * *', {
    name: 'archive-unused-registrations',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  archiveUnusedRegistrations(): Promise<void> {
    return this.jobs.run('archive-unused-registrations', async (manager) => ({
      usersArchived: await this.archiveInBatches(
        manager,
        ARCHIVE_NEVER_USED_REGISTRATIONS,
      ),
    }));
  }

  private async archiveInBatches(
    manager: EntityManager,
    statement: string,
  ): Promise<number> {
    let total = 0;

    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch += 1) {
      const [result] = await manager.query(statement, [BATCH_SIZE]);
      const archived = Number(result?.archived_count ?? result?.deleted_count ?? 0);
      total += archived;
      if (archived < BATCH_SIZE) break;
    }

    return total;
  }

  private async archiveAuditLogsInBatches(
    manager: EntityManager,
  ): Promise<number> {
    await manager.query(
      `SELECT set_config('app.audit_retention_cleanup', 'true', true)`,
    );
    return this.archiveInBatches(manager, ARCHIVE_OLD_AUDIT_LOGS);
  }
}
