import { MigrationInterface, QueryRunner } from 'typeorm';

export class MfaTotpAndPendingSignins1764000000006 implements MigrationInterface {
  name = 'MfaTotpAndPendingSignins1764000000006';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE auth.sessions
        ADD COLUMN mfa_method text,
        ADD COLUMN mfa_verified_at timestamptz,
        ADD CONSTRAINT ck_auth_sessions_mfa_method
          CHECK (mfa_method IS NULL OR mfa_method IN ('totp', 'backup-code', 'sms', 'passkey')),
        ADD CONSTRAINT ck_auth_sessions_mfa_metadata
          CHECK ((mfa_method IS NULL AND mfa_verified_at IS NULL) OR
                 (mfa_method IS NOT NULL AND mfa_verified_at IS NOT NULL));

      CREATE TABLE auth.mfa_factors (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL,
        user_id text NOT NULL,
        method text NOT NULL CHECK (method IN ('totp', 'sms', 'passkey')),
        encrypted_secret bytea,
        phone_number text,
        last_accepted_step bigint,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_mfa_factors_app_user UNIQUE (application_id, user_id),
        CONSTRAINT ck_mfa_factors_method_data CHECK (
          (method = 'totp' AND encrypted_secret IS NOT NULL AND phone_number IS NULL) OR
          (method = 'sms' AND encrypted_secret IS NULL AND phone_number IS NOT NULL AND last_accepted_step IS NULL) OR
          (method = 'passkey' AND encrypted_secret IS NULL AND phone_number IS NULL AND last_accepted_step IS NULL)
        ),
        CONSTRAINT fk_mfa_factors_app_user FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE
      );
      CREATE INDEX idx_mfa_factors_app_method
        ON auth.mfa_factors(application_id, method);

      CREATE TABLE auth.mfa_enrollments (
        enrollment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL,
        user_id text NOT NULL,
        session_id text NOT NULL,
        credential_version bigint NOT NULL,
        method text NOT NULL CHECK (method = 'totp'),
        encrypted_secret bytea NOT NULL,
        first_accepted_step bigint,
        first_code_digest bytea,
        expires_at timestamptz NOT NULL,
        attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_mfa_enrollments_app_user UNIQUE (application_id, user_id),
        CONSTRAINT fk_mfa_enrollments_app_user FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_mfa_enrollments_session FOREIGN KEY (application_id, user_id, session_id)
          REFERENCES auth.sessions(application_id, user_id, id) ON DELETE CASCADE
      );
      CREATE INDEX idx_mfa_enrollments_expiry
        ON auth.mfa_enrollments(expires_at, enrollment_id);

      CREATE TABLE auth.mfa_backup_codes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL,
        user_id text NOT NULL,
        code_digest bytea NOT NULL,
        consumed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_mfa_backup_codes_digest UNIQUE (application_id, user_id, code_digest),
        CONSTRAINT fk_mfa_backup_codes_app_user FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE
      );
      CREATE INDEX idx_mfa_backup_codes_unused
        ON auth.mfa_backup_codes(application_id, user_id, id)
        WHERE consumed_at IS NULL;

      CREATE TABLE auth.mfa_pending_signins (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        token_digest bytea NOT NULL UNIQUE,
        application_id uuid NOT NULL,
        user_id text NOT NULL,
        credential_version bigint NOT NULL,
        primary_method text NOT NULL CHECK (primary_method IN ('password', 'passwordless', 'device_verification')),
        identifier_hash text,
        device_hash bytea,
        mark_device_verified boolean NOT NULL DEFAULT false,
        expires_at timestamptz NOT NULL,
        attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
        consumed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_mfa_pending_signins_app_user FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE
      );
      CREATE INDEX idx_mfa_pending_signins_app_user_expiry
        ON auth.mfa_pending_signins(application_id, user_id, expires_at)
        WHERE consumed_at IS NULL;
    `);
  }

  async down(): Promise<void> {
    throw new Error('MFA enrollment and sign-in history cannot be downgraded safely.');
  }
}
