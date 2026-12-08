import { MigrationInterface, QueryRunner } from 'typeorm';

/** Fresh-database baseline for apps, app-local identities, credentials, and sessions. */
export class AppLocalIdentityBaseline1764000000000 implements MigrationInterface {
  name = 'AppLocalIdentityBaseline1764000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS citext`);
    await queryRunner.query(`
      CREATE SCHEMA apps;
      CREATE SCHEMA identity;
      CREATE SCHEMA auth;

      CREATE TABLE apps.applications (
        id uuid PRIMARY KEY,
        slug citext NOT NULL UNIQUE,
        name text NOT NULL,
        client_type text NOT NULL,
        status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE FUNCTION apps.reject_application_mutation()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'Application records are immutable. Add a new app with a new slug instead.'
          USING ERRCODE = '55000';
      END;
      $$;
      CREATE TRIGGER trg_applications_append_only
        BEFORE UPDATE OR DELETE ON apps.applications
        FOR EACH ROW EXECUTE FUNCTION apps.reject_application_mutation();

      CREATE TABLE apps.application_credentials (
        id text PRIMARY KEY,
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        secret_hash char(64) NOT NULL,
        revoked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX uq_application_credentials_one_active_per_app
        ON apps.application_credentials(application_id) WHERE revoked_at IS NULL;

      CREATE TABLE identity.users (
        id text PRIMARY KEY,
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        name text NOT NULL,
        email citext NOT NULL,
        email_verified boolean NOT NULL DEFAULT false,
        email_verified_at timestamptz,
        image text,
        username citext,
        phone_number text,
        credential_version bigint NOT NULL DEFAULT 0 CHECK (credential_version >= 0),
        deleted_at timestamptz,
        deletion_reason text CHECK (
          deletion_reason IS NULL OR (
            deleted_at IS NOT NULL AND deletion_reason IN ('user_requested', 'registration_cleanup')
          )
        ),
        first_login_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_identity_users_application_id UNIQUE (application_id, id),
        CONSTRAINT uq_identity_users_app_email UNIQUE (application_id, email),
        CONSTRAINT uq_identity_users_app_username UNIQUE (application_id, username)
      );
      CREATE INDEX idx_identity_users_never_logged_in_retention
        ON identity.users (created_at, id)
        WHERE first_login_at IS NULL AND deleted_at IS NULL;

      CREATE TABLE identity.accounts (
        id text PRIMARY KEY,
        account_id text NOT NULL,
        provider_id text NOT NULL,
        user_id text NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
        password_hash text,
        access_token text,
        refresh_token text,
        id_token text,
        access_token_expires_at timestamptz,
        refresh_token_expires_at timestamptz,
        scope text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(provider_id, account_id)
      );
      CREATE UNIQUE INDEX uq_identity_accounts_credential_user
        ON identity.accounts(user_id) WHERE provider_id = 'credential';

      CREATE TABLE identity.user_configs (
        id uuid PRIMARY KEY,
        user_id text NOT NULL UNIQUE REFERENCES identity.users(id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'active',
        is_banned boolean NOT NULL DEFAULT false,
        ban_expires_at timestamptz,
        creation_source text NOT NULL DEFAULT 'public_registration',
        created_by_user_id text,
        created_by_application_id uuid REFERENCES apps.applications(id),
        registration_cleanup_eligible boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE auth.jwks (
        id text PRIMARY KEY,
        public_key text NOT NULL,
        private_key text NOT NULL,
        alg text,
        crv text,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz
      );
      CREATE TABLE auth.sessions (
        id text PRIMARY KEY,
        token text NOT NULL UNIQUE,
        user_id text NOT NULL,
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        expires_at timestamptz NOT NULL,
        hard_expires_at timestamptz NOT NULL,
        ip_address text,
        user_agent text,
        refresh_generation integer NOT NULL DEFAULT 0 CHECK (refresh_generation >= 0),
        revoked_at timestamptz,
        deleted_at timestamptz,
        last_refreshed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_auth_sessions_application_id UNIQUE (application_id, id),
        CONSTRAINT uq_auth_sessions_application_user_id UNIQUE (application_id, user_id, id),
        CONSTRAINT fk_auth_sessions_application_user
          FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE
      );
      CREATE INDEX idx_auth_sessions_user_app ON auth.sessions(user_id, application_id);
      CREATE INDEX idx_auth_sessions_open_by_user ON auth.sessions(user_id)
        WHERE revoked_at IS NULL AND deleted_at IS NULL;
      CREATE INDEX idx_auth_sessions_retention
        ON auth.sessions ((LEAST(expires_at, hard_expires_at, revoked_at)))
        WHERE deleted_at IS NULL;

      CREATE TABLE auth.verifications (
        id text PRIMARY KEY,
        identifier text NOT NULL,
        value text NOT NULL,
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP SCHEMA IF EXISTS auth CASCADE;
      DROP SCHEMA IF EXISTS identity CASCADE;
      DROP SCHEMA IF EXISTS apps CASCADE;
    `);
  }
}
