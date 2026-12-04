import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddScheduledCleanupSupport1796400000000
  implements MigrationInterface
{
  name = 'AddScheduledCleanupSupport1796400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE events.webhook_deliveries
        ADD COLUMN finished_at timestamptz;

      UPDATE events.webhook_deliveries
      SET finished_at = now()
      WHERE status IN ('delivered', 'dead');

      CREATE OR REPLACE FUNCTION security.reject_audit_mutation()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF TG_OP = 'DELETE'
          AND current_setting('app.audit_retention_cleanup', true) = 'true' THEN
          RETURN OLD;
        END IF;
        RAISE EXCEPTION 'Audit log rows are append-only';
      END;
      $$;

      CREATE FUNCTION events.set_webhook_delivery_finished_at()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF NEW.status IN ('delivered', 'dead') THEN
          IF TG_OP = 'INSERT' OR OLD.status NOT IN ('delivered', 'dead') THEN
            NEW.finished_at := now();
          ELSE
            NEW.finished_at := COALESCE(OLD.finished_at, now());
          END IF;
        ELSE
          NEW.finished_at := NULL;
        END IF;
        RETURN NEW;
      END;
      $$;

      CREATE TRIGGER trg_webhook_delivery_finished_at
        BEFORE INSERT OR UPDATE OF status ON events.webhook_deliveries
        FOR EACH ROW
        EXECUTE FUNCTION events.set_webhook_delivery_finished_at();

      CREATE INDEX idx_auth_sessions_retention
        ON auth.sessions ((LEAST(expires_at, hard_expires_at, revoked_at)));
      CREATE INDEX idx_login_attempts_retention
        ON security.login_attempts (attempted_at, id);
      CREATE INDEX idx_account_lockouts_retention
        ON security.account_lockouts (locked_until, id);
      CREATE INDEX idx_security_events_retention
        ON security.security_events (created_at, id);
      CREATE INDEX idx_audit_logs_retention
        ON security.audit_logs (created_at, id);
      CREATE INDEX idx_webhook_deliveries_retention
        ON events.webhook_deliveries (finished_at, id)
        WHERE status IN ('delivered', 'dead');
      CREATE INDEX idx_domain_events_retention
        ON events.domain_events (created_at, id);
      CREATE INDEX idx_webhook_deliveries_event_reference
        ON events.webhook_deliveries (application_id, event_id);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS events.idx_webhook_deliveries_event_reference;
      DROP INDEX IF EXISTS events.idx_domain_events_retention;
      DROP INDEX IF EXISTS events.idx_webhook_deliveries_retention;
      DROP INDEX IF EXISTS security.idx_security_events_retention;
      DROP INDEX IF EXISTS security.idx_audit_logs_retention;
      DROP INDEX IF EXISTS security.idx_account_lockouts_retention;
      DROP INDEX IF EXISTS security.idx_login_attempts_retention;
      DROP INDEX IF EXISTS auth.idx_auth_sessions_retention;
      DROP TRIGGER IF EXISTS trg_webhook_delivery_finished_at
        ON events.webhook_deliveries;
      DROP FUNCTION IF EXISTS events.set_webhook_delivery_finished_at();
      ALTER TABLE events.webhook_deliveries DROP COLUMN IF EXISTS finished_at;
      CREATE OR REPLACE FUNCTION security.reject_audit_mutation()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'Audit log rows are append-only';
      END;
      $$;
    `);
  }
}
