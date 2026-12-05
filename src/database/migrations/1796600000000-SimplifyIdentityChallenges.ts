import { MigrationInterface, QueryRunner } from 'typeorm';

const STARTER_SCOPES = [
  'auth:login',
  'tokens:verify',
  'tokens:refresh',
  'sessions:read:self',
  'sessions:revoke:self',
  'app-access:check',
  'users:register',
  'users:verify-email',
  'users:reset-password',
  'users:change-email',
  'users:change-username',
  'users:delete-account',
  'users:restore-account',
];

export class SimplifyIdentityChallenges1796600000000 implements MigrationInterface {
  name = 'SimplifyIdentityChallenges1796600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE challenges.instances
      SET status = 'revoked', proof_digest = NULL, updated_at = now()
      WHERE status IN ('pending', 'verified');
      UPDATE challenges.instances SET proof_digest = NULL WHERE proof_digest IS NOT NULL;
      ALTER TABLE challenges.instances DROP CONSTRAINT instances_challenge_type_fkey;
      DROP TABLE challenges.catalog;

      ALTER TABLE identity.users
        ADD COLUMN credential_version bigint NOT NULL DEFAULT 0,
        ADD COLUMN deletion_reason text,
        ADD CONSTRAINT chk_identity_users_credential_version CHECK (credential_version >= 0),
        ADD CONSTRAINT chk_identity_users_deletion_reason CHECK (
          deletion_reason IS NULL OR (
            deleted_at IS NOT NULL AND deletion_reason IN ('user_requested', 'registration_cleanup')
          )
        );
      ALTER TABLE identity.user_application_access
        ADD COLUMN revocation_reason text,
        ADD CONSTRAINT chk_identity_access_revocation_reason CHECK (
          revocation_reason IS NULL OR (
            status = 'revoked' AND revoked_at IS NOT NULL AND revocation_reason = 'account_deleted'
          )
        );
      CREATE INDEX idx_identity_access_active_by_user ON identity.user_application_access(user_id)
        WHERE status = 'active';
      CREATE INDEX idx_auth_sessions_open_by_user ON auth.sessions(user_id)
        WHERE revoked_at IS NULL AND deleted_at IS NULL;

      CREATE TABLE challenges.otp_challenges (
        challenge_id text PRIMARY KEY,
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        purpose text NOT NULL CHECK (purpose IN (
          'email-verification', 'password-reset', 'email-change', 'username-change'
        )),
        user_id text NOT NULL REFERENCES identity.users(id),
        grant_id uuid NOT NULL REFERENCES identity.user_application_access(id),
        recipient_email text NOT NULL,
        credential_version bigint,
        session_id text REFERENCES auth.sessions(id),
        target text NOT NULL,
        operation_data jsonb NOT NULL DEFAULT '{}'::jsonb,
        proof_digest text NOT NULL,
        expires_at timestamptz NOT NULL,
        max_attempts smallint NOT NULL DEFAULT 5 CHECK (max_attempts = 5),
        attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND max_attempts),
        consumed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX uq_challenge_otp_app_purpose_user
        ON challenges.otp_challenges(application_id, purpose, user_id);
      CREATE INDEX idx_challenge_otp_expiry
        ON challenges.otp_challenges(expires_at, challenge_id);

      INSERT INTO system.policy_definitions(key, value_type, scope, default_value, availability) VALUES
        ('email_verification.mode', 'string', 'application', '"external"'::jsonb, 'available'),
        ('identity.management', 'boolean', 'application', 'false'::jsonb, 'available'),
        ('account.allow_reregistration', 'boolean', 'application', 'false'::jsonb, 'available');
      INSERT INTO system.policy_allowed_values(policy_key, value) VALUES
        ('email_verification.mode', '"external"'::jsonb),
        ('email_verification.mode', '"managed"'::jsonb);
      CREATE UNIQUE INDEX uq_apps_single_identity_management
        ON apps.application_policy_entries(key)
        WHERE key = 'identity.management' AND value = 'true'::jsonb;

      INSERT INTO events.event_catalog(name, description, payload_fields) VALUES
        ('user.email.verified', 'A user verified an email address for an app grant.', ARRAY['userId','source']),
        ('user.email.changed', 'A user changed their verified email address.', ARRAY['userId','source']),
        ('user.username.changed', 'A user changed their username.', ARRAY['userId','source']),
        ('user.password.changed', 'A user changed their password.', ARRAY['userId','source']),
        ('user.deleted', 'A user self-deleted their identity.', ARRAY['userId','source']),
        ('user.restored', 'A user restored an eligible identity or app grant.', ARRAY['userId','source'])
      ON CONFLICT (name) DO NOTHING;
    `);

    await queryRunner.query(
      `WITH original_credentials AS (
         SELECT c.id, c.revoked_at, c.expires_at,
           count(*) OVER (PARTITION BY c.application_id) AS matches
         FROM apps.application_credentials c
         JOIN apps.applications a ON a.id = c.application_id
         WHERE a.status = 'active' AND c.name = (a.slug::text || '-bootstrap')
           AND c.created_at = a.created_at
       )
       INSERT INTO apps.application_credential_scopes (credential_id, scope)
       SELECT original.id, scopes.scope
       FROM original_credentials original
       CROSS JOIN unnest($1::text[]) AS scopes(scope)
       WHERE original.matches = 1 AND original.revoked_at IS NULL
         AND (original.expires_at IS NULL OR original.expires_at > now())
       ON CONFLICT (credential_id, scope) DO NOTHING`,
      [STARTER_SCOPES],
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE apps.application_policy_entries DISABLE TRIGGER trg_application_policy_immutable;
      DELETE FROM apps.application_policy_entries
        WHERE key IN ('email_verification.mode','identity.management','account.allow_reregistration');
      ALTER TABLE apps.application_policy_entries ENABLE TRIGGER trg_application_policy_immutable;
      DROP INDEX apps.uq_apps_single_identity_management;
      DELETE FROM system.policy_allowed_values WHERE policy_key = 'email_verification.mode';
      DELETE FROM system.policy_definitions
        WHERE key IN ('email_verification.mode','identity.management','account.allow_reregistration');
      DELETE FROM events.event_catalog WHERE name IN (
        'user.email.verified','user.email.changed','user.username.changed',
        'user.password.changed','user.deleted','user.restored'
      );
      DROP TABLE challenges.otp_challenges;
      DROP INDEX auth.idx_auth_sessions_open_by_user;
      DROP INDEX identity.idx_identity_access_active_by_user;
      ALTER TABLE identity.user_application_access DROP COLUMN revocation_reason;
      ALTER TABLE identity.users DROP COLUMN deletion_reason, DROP COLUMN credential_version;

      CREATE TABLE challenges.catalog (
        type text PRIMARY KEY,
        default_expiry_seconds integer,
        max_attempts integer NOT NULL CHECK (max_attempts >= 0),
        delivery_channel text NOT NULL,
        template_key text NOT NULL
      );
      INSERT INTO challenges.catalog(type, default_expiry_seconds, max_attempts, delivery_channel, template_key) VALUES
        ('password-reset', 900, 5, 'email', 'password-reset'),
        ('forgotten-credentials', 900, 5, 'email', 'forgotten-credentials'),
        ('email-verification', 900, 5, 'email', 'email-verification'),
        ('otp-verification', 300, 5, 'email', 'otp-verification'),
        ('security-alert', NULL, 0, 'email', 'security-alert'),
        ('invitation', 86400, 5, 'email', 'invitation'),
        ('magic-link', 900, 5, 'email', 'magic-link'),
        ('mfa', 300, 5, 'email', 'mfa');
      ALTER TABLE challenges.instances ADD CONSTRAINT instances_challenge_type_fkey
        FOREIGN KEY (challenge_type) REFERENCES challenges.catalog(type);
    `);
  }
}
