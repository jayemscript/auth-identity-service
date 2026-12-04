import { MigrationInterface, QueryRunner } from 'typeorm';

export class UnifyRegistrationAndSoftDeleteCleanup1796500000000
  implements MigrationInterface
{
  name = 'UnifyRegistrationAndSoftDeleteCleanup1796500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE apps.application_policy_entries
        DISABLE TRIGGER trg_application_policy_immutable;
      DELETE FROM apps.application_policy_entries WHERE key = 'registration.mode';
      ALTER TABLE apps.application_policy_entries
        ENABLE TRIGGER trg_application_policy_immutable;
      DELETE FROM system.policy_allowed_values WHERE policy_key = 'registration.mode';
      DELETE FROM system.policy_definitions WHERE key = 'registration.mode';

      ALTER TABLE identity.users
        ADD COLUMN first_login_at timestamptz,
        ADD COLUMN deleted_at timestamptz;
      ALTER TABLE identity.user_configs
        ADD COLUMN registration_cleanup_eligible boolean NOT NULL DEFAULT false;
      ALTER TABLE auth.sessions ADD COLUMN deleted_at timestamptz;
      ALTER TABLE security.login_attempts ADD COLUMN deleted_at timestamptz;
      ALTER TABLE security.account_lockouts ADD COLUMN deleted_at timestamptz;
      ALTER TABLE security.security_events ADD COLUMN deleted_at timestamptz;
      ALTER TABLE security.audit_logs ADD COLUMN deleted_at timestamptz;
      ALTER TABLE events.webhook_deliveries ADD COLUMN deleted_at timestamptz;
      ALTER TABLE events.domain_events ADD COLUMN deleted_at timestamptz;

      CREATE INDEX idx_identity_users_never_logged_in_retention
        ON identity.users (created_at, id)
        WHERE first_login_at IS NULL AND deleted_at IS NULL;

      DROP INDEX auth.idx_auth_sessions_retention;
      CREATE INDEX idx_auth_sessions_retention
        ON auth.sessions ((LEAST(expires_at, hard_expires_at, revoked_at)))
        WHERE deleted_at IS NULL;
      DROP INDEX security.idx_login_attempts_retention;
      CREATE INDEX idx_login_attempts_retention
        ON security.login_attempts (attempted_at, id)
        WHERE deleted_at IS NULL;
      DROP INDEX security.idx_account_lockouts_retention;
      CREATE INDEX idx_account_lockouts_retention
        ON security.account_lockouts (locked_until, id)
        WHERE deleted_at IS NULL;
      DROP INDEX security.idx_security_events_retention;
      CREATE INDEX idx_security_events_retention
        ON security.security_events (created_at, id)
        WHERE deleted_at IS NULL;
      DROP INDEX security.idx_audit_logs_retention;
      CREATE INDEX idx_audit_logs_retention
        ON security.audit_logs (created_at, id)
        WHERE deleted_at IS NULL;
      DROP INDEX events.idx_webhook_deliveries_retention;
      CREATE INDEX idx_webhook_deliveries_retention
        ON events.webhook_deliveries (finished_at, id)
        WHERE status IN ('delivered', 'dead') AND deleted_at IS NULL;
      DROP INDEX events.idx_domain_events_retention;
      CREATE INDEX idx_domain_events_retention
        ON events.domain_events (created_at, id)
        WHERE deleted_at IS NULL;

      CREATE OR REPLACE FUNCTION security.reject_audit_mutation()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF TG_OP = 'UPDATE'
          AND current_setting('app.audit_retention_cleanup', true) = 'true'
          AND OLD.deleted_at IS NULL
          AND NEW.deleted_at IS NOT NULL
          AND (to_jsonb(NEW) - 'deleted_at') = (to_jsonb(OLD) - 'deleted_at') THEN
          RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Audit log rows are append-only';
      END;
      $$;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS identity.idx_identity_users_never_logged_in_retention;

      DROP INDEX auth.idx_auth_sessions_retention;
      CREATE INDEX idx_auth_sessions_retention
        ON auth.sessions ((LEAST(expires_at, hard_expires_at, revoked_at)));
      DROP INDEX security.idx_login_attempts_retention;
      CREATE INDEX idx_login_attempts_retention
        ON security.login_attempts (attempted_at, id);
      DROP INDEX security.idx_account_lockouts_retention;
      CREATE INDEX idx_account_lockouts_retention
        ON security.account_lockouts (locked_until, id);
      DROP INDEX security.idx_security_events_retention;
      CREATE INDEX idx_security_events_retention
        ON security.security_events (created_at, id);
      DROP INDEX security.idx_audit_logs_retention;
      CREATE INDEX idx_audit_logs_retention
        ON security.audit_logs (created_at, id);
      DROP INDEX events.idx_webhook_deliveries_retention;
      CREATE INDEX idx_webhook_deliveries_retention
        ON events.webhook_deliveries (finished_at, id)
        WHERE status IN ('delivered', 'dead');
      DROP INDEX events.idx_domain_events_retention;
      CREATE INDEX idx_domain_events_retention
        ON events.domain_events (created_at, id);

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

      ALTER TABLE events.domain_events DROP COLUMN deleted_at;
      ALTER TABLE events.webhook_deliveries DROP COLUMN deleted_at;
      ALTER TABLE security.audit_logs DROP COLUMN deleted_at;
      ALTER TABLE security.security_events DROP COLUMN deleted_at;
      ALTER TABLE security.account_lockouts DROP COLUMN deleted_at;
      ALTER TABLE security.login_attempts DROP COLUMN deleted_at;
      ALTER TABLE auth.sessions DROP COLUMN deleted_at;
      ALTER TABLE identity.users DROP COLUMN deleted_at, DROP COLUMN first_login_at;
      ALTER TABLE identity.user_configs DROP COLUMN registration_cleanup_eligible;

      INSERT INTO system.policy_definitions
        (key, value_type, scope, default_value, availability)
      VALUES ('registration.mode', 'string', 'application', '"disabled"', 'available')
      ON CONFLICT (key) DO NOTHING;
      INSERT INTO system.policy_allowed_values(policy_key, value)
        SELECT 'registration.mode', value
        FROM jsonb_array_elements('["public","any","disabled"]') value
        ON CONFLICT DO NOTHING;
    `);
  }
}
