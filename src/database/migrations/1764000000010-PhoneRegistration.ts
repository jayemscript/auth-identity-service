import { MigrationInterface, QueryRunner } from 'typeorm';

export class PhoneRegistration1764000000010 implements MigrationInterface {
  name = 'PhoneRegistration1764000000010';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE identity.users
        ALTER COLUMN email DROP NOT NULL,
        ADD COLUMN login_method text NOT NULL DEFAULT 'email',
        ADD COLUMN login_phone_number text,
        ADD COLUMN login_phone_verified_at timestamptz,
        ADD CONSTRAINT ck_identity_users_login_method
          CHECK (login_method IN ('email', 'phone')),
        ADD CONSTRAINT ck_identity_users_login_contact
          CHECK (
            (login_method = 'email' AND email IS NOT NULL
              AND login_phone_number IS NULL AND login_phone_verified_at IS NULL)
            OR
            (login_method = 'phone' AND login_phone_number IS NOT NULL
              AND login_phone_verified_at IS NOT NULL)
          ),
        ADD CONSTRAINT ck_identity_users_login_phone_format
          CHECK (login_phone_number IS NULL OR login_phone_number ~ '^\\+[1-9][0-9]{7,14}$');

      CREATE UNIQUE INDEX uq_identity_users_app_login_phone
        ON identity.users(application_id, login_phone_number)
        WHERE login_phone_number IS NOT NULL;

      CREATE TABLE auth.phone_registration_challenges (
        challenge_id text PRIMARY KEY,
        application_id uuid NOT NULL REFERENCES apps.applications(id),
        phone_number text NOT NULL CHECK (phone_number ~ '^\\+[1-9][0-9]{7,14}$'),
        code_digest text NOT NULL,
        expires_at timestamptz NOT NULL,
        max_attempts smallint NOT NULL DEFAULT 5 CHECK (max_attempts = 5),
        attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND max_attempts),
        consumed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_phone_registration_app_phone UNIQUE (application_id, phone_number)
      );
      CREATE INDEX idx_phone_registration_challenges_expiry
        ON auth.phone_registration_challenges(expires_at, challenge_id);
    `);
  }

  async down(): Promise<void> {
    throw new Error('Phone registration challenges cannot be downgraded safely.');
  }
}
