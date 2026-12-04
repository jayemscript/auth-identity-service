import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { EntityManager } from 'typeorm';
import { ScheduledJobRunner, ScheduledJobResult } from './scheduled-job-runner.service';

const BATCH_SIZE = 500;
const MAX_BATCHES_PER_RUN = 20;

const DELETE_EXPIRED_SESSIONS = `
  WITH selected AS (
    SELECT id
    FROM auth.sessions
    WHERE LEAST(expires_at, hard_expires_at, revoked_at) < now() - interval '30 days'
    ORDER BY LEAST(expires_at, hard_expires_at, revoked_at), id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM auth.sessions sessions
    USING selected
    WHERE sessions.id = selected.id
    RETURNING 1
  )
  SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_OLD_LOGIN_ATTEMPTS = `
  WITH selected AS (
    SELECT id
    FROM security.login_attempts
    WHERE attempted_at < now() - interval '30 days'
    ORDER BY attempted_at, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM security.login_attempts attempts
    USING selected
    WHERE attempts.id = selected.id
    RETURNING 1
  )
  SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_OLD_LOCKOUTS = `
  WITH selected AS (
    SELECT id
    FROM security.account_lockouts
    WHERE locked_until < now() - interval '30 days'
    ORDER BY locked_until, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM security.account_lockouts lockouts
    USING selected
    WHERE lockouts.id = selected.id
    RETURNING 1
  )
  SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_OLD_SECURITY_EVENTS = `
  WITH selected AS (
    SELECT id
    FROM security.security_events
    WHERE created_at < now() - interval '90 days'
    ORDER BY created_at, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM security.security_events events
    USING selected
    WHERE events.id = selected.id
    RETURNING 1
  )
  SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_OLD_AUDIT_LOGS = `
  WITH selected AS (
    SELECT id
    FROM security.audit_logs
    WHERE created_at < now() - interval '365 days'
    ORDER BY created_at, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM security.audit_logs logs
    USING selected
    WHERE logs.id = selected.id
    RETURNING 1
  )
  SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_TERMINAL_WEBHOOK_DELIVERIES = `
  WITH selected AS (
    SELECT id
    FROM events.webhook_deliveries
    WHERE status IN ('delivered', 'dead')
      AND finished_at < now() - interval '90 days'
    ORDER BY finished_at, id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM events.webhook_deliveries deliveries
    USING selected
    WHERE deliveries.id = selected.id
    RETURNING 1
  )
  SELECT count(*)::int AS deleted_count FROM deleted`;

const DELETE_OLD_ORPHANED_DOMAIN_EVENTS = `
  WITH selected AS (
    SELECT event.application_id, event.id
    FROM events.domain_events event
    WHERE event.created_at < now() - interval '90 days'
      AND NOT EXISTS (
        SELECT 1
        FROM events.webhook_deliveries delivery
        WHERE delivery.application_id = event.application_id
          AND delivery.event_id = event.id
      )
    ORDER BY event.created_at, event.id
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM events.domain_events events
    USING selected
    WHERE events.application_id = selected.application_id
      AND events.id = selected.id
    RETURNING 1
  )
  SELECT count(*)::int AS deleted_count FROM deleted`;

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
      sessions: await this.deleteInBatches(manager, DELETE_EXPIRED_SESSIONS),
    }));
  }

  @Cron('20 * * * *', {
    name: 'cleanup-security-history',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  cleanupSecurityHistory(): Promise<void> {
    return this.jobs.run('cleanup-security-history', async (manager) => ({
      loginAttempts: await this.deleteInBatches(
        manager,
        DELETE_OLD_LOGIN_ATTEMPTS,
      ),
      expiredLockouts: await this.deleteInBatches(manager, DELETE_OLD_LOCKOUTS),
      securityEvents: await this.deleteInBatches(
        manager,
        DELETE_OLD_SECURITY_EVENTS,
      ),
      auditLogs: await this.deleteAuditLogsInBatches(manager),
    }));
  }

  @Cron('30 * * * *', {
    name: 'cleanup-domain-events',
    timeZone: 'UTC',
    waitForCompletion: true,
  })
  cleanupEvents(): Promise<void> {
    return this.jobs.run('cleanup-domain-events', async (manager) => ({
      webhookDeliveries: await this.deleteInBatches(
        manager,
        DELETE_TERMINAL_WEBHOOK_DELIVERIES,
      ),
      domainEvents: await this.deleteInBatches(
        manager,
        DELETE_OLD_ORPHANED_DOMAIN_EVENTS,
      ),
    }));
  }

  private async deleteInBatches(
    manager: EntityManager,
    statement: string,
  ): Promise<number> {
    let total = 0;

    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch += 1) {
      const [result] = await manager.query(statement, [BATCH_SIZE]);
      const deleted = Number(result?.deleted_count ?? 0);
      total += deleted;
      if (deleted < BATCH_SIZE) break;
    }

    return total;
  }

  private async deleteAuditLogsInBatches(
    manager: EntityManager,
  ): Promise<number> {
    await manager.query(
      `SELECT set_config('app.audit_retention_cleanup', 'true', true)`,
    );
    return this.deleteInBatches(manager, DELETE_OLD_AUDIT_LOGS);
  }
}
