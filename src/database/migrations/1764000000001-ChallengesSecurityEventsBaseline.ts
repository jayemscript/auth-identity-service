import { MigrationInterface, QueryRunner } from 'typeorm';

/** Fresh-database baseline for S01 challenge storage, security controls, and the event outbox. */
export class ChallengesSecurityEventsBaseline1764000000001 implements MigrationInterface {
  name = 'ChallengesSecurityEventsBaseline1764000000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE SCHEMA challenges;
      CREATE SCHEMA security;
      CREATE SCHEMA events;

      CREATE TABLE security.audit_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid REFERENCES apps.applications(id),
        actor_user_id text,
        target_user_id text,
        action text NOT NULL,
        outcome text NOT NULL DEFAULT 'success'
          CHECK (outcome IN ('success', 'denied', 'failure')),
        changes jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        FOREIGN KEY (application_id, actor_user_id)
          REFERENCES identity.users(application_id, id),
        FOREIGN KEY (application_id, target_user_id)
          REFERENCES identity.users(application_id, id)
      );
      CREATE INDEX idx_audit_app_time ON security.audit_logs(application_id, created_at DESC);
      CREATE INDEX idx_audit_actor_time ON security.audit_logs(actor_user_id, created_at DESC);
      CREATE INDEX idx_audit_target_time ON security.audit_logs(target_user_id, created_at DESC);
      CREATE INDEX idx_audit_logs_retention ON security.audit_logs(created_at, id)
        WHERE deleted_at IS NULL;
      CREATE FUNCTION security.reject_audit_mutation()
      RETURNS trigger LANGUAGE plpgsql AS $$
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
      CREATE TRIGGER trg_audit_append_only
        BEFORE UPDATE OR DELETE ON security.audit_logs
        FOR EACH ROW EXECUTE FUNCTION security.reject_audit_mutation();

      CREATE TABLE security.security_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        user_id text,
        event_type text NOT NULL,
        severity text NOT NULL DEFAULT 'info',
        details jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id)
      );
      CREATE INDEX idx_security_events_app_time
        ON security.security_events(application_id, created_at DESC);
      CREATE INDEX idx_security_events_retention
        ON security.security_events(created_at, id) WHERE deleted_at IS NULL;

      CREATE TABLE security.login_attempts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        subject_hash bytea NOT NULL,
        user_id text,
        ip_address inet,
        succeeded boolean NOT NULL,
        attempted_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id)
      );
      CREATE INDEX idx_login_attempt_subject_time
        ON security.login_attempts(application_id, subject_hash, attempted_at DESC);
      CREATE INDEX idx_login_attempts_retention
        ON security.login_attempts(attempted_at, id) WHERE deleted_at IS NULL;

      CREATE TABLE security.account_lockouts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        subject_hash bytea NOT NULL,
        user_id text,
        failed_attempts integer NOT NULL CHECK (failed_attempts >= 0),
        locked_until timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        unlocked_at timestamptz,
        unlocked_by_user_id text,
        deleted_at timestamptz,
        FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id),
        FOREIGN KEY (application_id, unlocked_by_user_id)
          REFERENCES identity.users(application_id, id)
      );
      CREATE INDEX idx_account_lockout_active
        ON security.account_lockouts(application_id, subject_hash, locked_until)
        WHERE unlocked_at IS NULL AND deleted_at IS NULL;
      CREATE INDEX idx_account_lockouts_retention
        ON security.account_lockouts(locked_until, id) WHERE deleted_at IS NULL;

      CREATE TABLE security.ip_rules (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        operation text NOT NULL CHECK (operation IN ('login', 'registration')),
        effect text NOT NULL CHECK (effect IN ('allow', 'deny')),
        network cidr NOT NULL,
        expires_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_ip_rules_app_operation
        ON security.ip_rules(application_id, operation);

      CREATE TABLE security.email_domain_rules (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        effect text NOT NULL CHECK (effect IN ('allow', 'deny')),
        domain text NOT NULL,
        expires_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(application_id, effect, domain)
      );
      CREATE INDEX idx_email_domain_rules_app
        ON security.email_domain_rules(application_id, domain);

      CREATE TABLE security.user_devices (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        user_id text NOT NULL,
        device_hash bytea NOT NULL,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(application_id, user_id, device_hash),
        UNIQUE(application_id, id),
        UNIQUE(application_id, user_id, id),
        FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE
      );
      ALTER TABLE auth.sessions ADD COLUMN device_id uuid;
      ALTER TABLE auth.sessions ADD CONSTRAINT fk_sessions_device_app_user
        FOREIGN KEY (application_id, user_id, device_id)
        REFERENCES security.user_devices(application_id, user_id, id);

      CREATE TABLE challenges.otp_challenges (
        challenge_id text PRIMARY KEY,
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        purpose text NOT NULL CHECK (purpose IN (
          'email-verification', 'password-reset', 'email-change', 'username-change'
        )),
        user_id text NOT NULL,
        recipient_email citext NOT NULL,
        credential_version bigint,
        session_id text,
        target text NOT NULL,
        operation_data jsonb NOT NULL DEFAULT '{}'::jsonb,
        proof_digest text NOT NULL,
        expires_at timestamptz NOT NULL,
        max_attempts smallint NOT NULL DEFAULT 5 CHECK (max_attempts = 5),
        attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND max_attempts),
        consumed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_challenge_otp_app_purpose_user
          UNIQUE (application_id, purpose, user_id),
        FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE,
        FOREIGN KEY (application_id, user_id, session_id)
          REFERENCES auth.sessions(application_id, user_id, id)
      );
      CREATE INDEX idx_challenge_otp_expiry
        ON challenges.otp_challenges(expires_at, challenge_id);

      CREATE TABLE events.event_catalog (
        name text PRIMARY KEY,
        description text NOT NULL,
        payload_fields text[] NOT NULL
      );
      INSERT INTO events.event_catalog(name, description, payload_fields) VALUES
        ('user.created', 'An app-local user account was created.', ARRAY['userId','source']),
        ('user.email.verified', 'An app-local account verified its email address.', ARRAY['userId','source']),
        ('user.email.changed', 'An app-local account changed its verified email address.', ARRAY['userId','source']),
        ('user.username.changed', 'An app-local account changed its username.', ARRAY['userId','source']),
        ('user.password.changed', 'An app-local account changed its password.', ARRAY['userId','source']),
        ('user.deleted', 'An app-local account was self-deleted.', ARRAY['userId','source']),
        ('user.restored', 'An eligible app-local account was restored.', ARRAY['userId','source']),
        ('session.created', 'A session was created after a successful login.', ARRAY['sessionId','userId']),
        ('session.revoked', 'A session was revoked.', ARRAY['sessionId','userId','reason']);

      CREATE TABLE events.domain_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        event_type text NOT NULL REFERENCES events.event_catalog(name),
        schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version > 0),
        aggregate_type text NOT NULL CHECK (aggregate_type IN ('user', 'session')),
        aggregate_id text NOT NULL,
        payload jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        UNIQUE(application_id, id)
      );
      CREATE INDEX idx_domain_events_app_time
        ON events.domain_events(application_id, created_at);
      CREATE INDEX idx_domain_events_retention
        ON events.domain_events(created_at, id) WHERE deleted_at IS NULL;

      CREATE TABLE events.webhook_endpoints (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        endpoint_key text NOT NULL,
        url text NOT NULL,
        event_types text[] NOT NULL,
        secret_reference text NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(application_id, endpoint_key),
        UNIQUE(application_id, id)
      );
      CREATE FUNCTION events.validate_webhook_event_types()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM unnest(NEW.event_types) AS item(name)
          WHERE NOT EXISTS (
            SELECT 1 FROM events.event_catalog catalog WHERE catalog.name = item.name
          )
        ) THEN
          RAISE EXCEPTION 'Webhook endpoint contains an unsupported event type';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER trg_validate_webhook_event_types
        BEFORE INSERT OR UPDATE OF event_types ON events.webhook_endpoints
        FOR EACH ROW EXECUTE FUNCTION events.validate_webhook_event_types();

      CREATE TABLE events.webhook_deliveries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        endpoint_id uuid NOT NULL,
        event_id uuid NOT NULL,
        status text NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'delivered', 'failed', 'dead')),
        attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
        next_attempt_at timestamptz NOT NULL DEFAULT now(),
        finished_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz,
        UNIQUE(endpoint_id, event_id),
        FOREIGN KEY (application_id, endpoint_id)
          REFERENCES events.webhook_endpoints(application_id, id),
        FOREIGN KEY (application_id, event_id)
          REFERENCES events.domain_events(application_id, id)
      );
      CREATE INDEX idx_webhook_delivery_pending
        ON events.webhook_deliveries(status, next_attempt_at)
        WHERE status IN ('pending', 'failed');
      CREATE INDEX idx_webhook_deliveries_event_reference
        ON events.webhook_deliveries(application_id, event_id);
      CREATE INDEX idx_webhook_deliveries_retention
        ON events.webhook_deliveries(finished_at, id)
        WHERE status IN ('delivered', 'dead') AND deleted_at IS NULL;

      CREATE FUNCTION events.set_webhook_delivery_finished_at()
      RETURNS trigger LANGUAGE plpgsql AS $$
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
        FOR EACH ROW EXECUTE FUNCTION events.set_webhook_delivery_finished_at();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP SCHEMA IF EXISTS challenges CASCADE;
      DROP SCHEMA IF EXISTS events CASCADE;
      DROP SCHEMA IF EXISTS security CASCADE;
    `);
  }
}
