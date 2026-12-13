import { MigrationInterface, QueryRunner } from 'typeorm';

export class TotpRecovery1764000000011 implements MigrationInterface {
  name = 'TotpRecovery1764000000011';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE challenges.otp_challenges DROP CONSTRAINT IF EXISTS chk_otp_challenges_purpose;
      ALTER TABLE challenges.otp_challenges ADD CONSTRAINT chk_otp_challenges_purpose CHECK (purpose IN (
        'email-verification','password-reset','email-change','username-change','account-unlock',
        'passwordless-login','device-verification','totp-recovery'));
      CREATE TABLE auth.mfa_recovery_enrollments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), application_id uuid NOT NULL, user_id text NOT NULL,
        recovery_digest bytea NOT NULL UNIQUE, credential_version bigint NOT NULL, encrypted_secret bytea NOT NULL,
        device_hash bytea, first_accepted_step bigint, first_code_digest bytea,
        attempt_count smallint NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 5),
        expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_mfa_recovery_user UNIQUE(application_id,user_id),
        CONSTRAINT fk_mfa_recovery_user FOREIGN KEY(application_id,user_id)
          REFERENCES identity.users(application_id,id) ON DELETE CASCADE);
      CREATE INDEX idx_mfa_recovery_expiry ON auth.mfa_recovery_enrollments(expires_at);
      CREATE TABLE auth.mfa_recovery_notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), application_id uuid NOT NULL, user_id text NOT NULL,
        recipient_email citext NOT NULL, recovered_at timestamptz NOT NULL, acknowledged_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_mfa_recovery_notice_user FOREIGN KEY(application_id,user_id)
          REFERENCES identity.users(application_id,id) ON DELETE CASCADE);
      CREATE INDEX idx_mfa_recovery_notice_pending ON auth.mfa_recovery_notifications(application_id,created_at)
        WHERE acknowledged_at IS NULL;
    `);
  }
  async down(): Promise<void> { throw new Error('MFA recovery history cannot be downgraded safely.'); }
}
