import { MigrationInterface, QueryRunner } from 'typeorm';

export class MfaPasskeys1764000000008 implements MigrationInterface {
  name = 'MfaPasskeys1764000000008';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE auth.mfa_passkey_credentials (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL,
        user_id text NOT NULL,
        credential_id text NOT NULL,
        public_key bytea NOT NULL,
        counter bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
        transports text[] NOT NULL DEFAULT '{}',
        device_type text NOT NULL CHECK (device_type IN ('singleDevice', 'multiDevice')),
        backed_up boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_used_at timestamptz,
        CONSTRAINT uq_mfa_passkey_app_credential UNIQUE (application_id, credential_id),
        CONSTRAINT fk_mfa_passkey_app_user FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE
      );
      CREATE INDEX idx_mfa_passkey_user
        ON auth.mfa_passkey_credentials(application_id, user_id, created_at);

      CREATE TABLE auth.mfa_passkey_ceremonies (
        ceremony_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        challenge text NOT NULL,
        application_id uuid NOT NULL,
        user_id text NOT NULL,
        session_id text,
        pending_signin_id uuid,
        operation text NOT NULL CHECK (operation IN ('enrollment', 'authentication')),
        credential_version bigint NOT NULL,
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_mfa_passkey_ceremony_owner CHECK (num_nonnulls(session_id, pending_signin_id) = 1),
        CONSTRAINT fk_mfa_passkey_ceremony_user FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_mfa_passkey_ceremony_session FOREIGN KEY (application_id, user_id, session_id)
          REFERENCES auth.sessions(application_id, user_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_mfa_passkey_ceremony_pending FOREIGN KEY (application_id, user_id, pending_signin_id)
          REFERENCES auth.mfa_pending_signins(application_id, user_id, id) ON DELETE CASCADE
      );
      CREATE INDEX idx_mfa_passkey_ceremonies_expiry
        ON auth.mfa_passkey_ceremonies(expires_at, ceremony_id);
    `);
  }

  async down(): Promise<void> {
    throw new Error('Passkey registrations and WebAuthn ceremony history cannot be downgraded safely.');
  }
}
