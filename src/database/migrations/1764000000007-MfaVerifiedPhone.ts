import { MigrationInterface, QueryRunner } from 'typeorm';

export class MfaVerifiedPhone1764000000007 implements MigrationInterface {
  name = 'MfaVerifiedPhone1764000000007';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE identity.users ADD COLUMN phone_verified_at timestamptz;
      ALTER TABLE auth.mfa_pending_signins
        ADD CONSTRAINT uq_mfa_pending_signins_app_user_id UNIQUE (application_id, user_id, id);

      CREATE TABLE auth.mfa_phone_challenges (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        challenge_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
        application_id uuid NOT NULL,
        user_id text NOT NULL,
        session_id text,
        pending_signin_id uuid,
        credential_version bigint NOT NULL,
        phone_number text NOT NULL CHECK (phone_number ~ '^\\+[1-9][0-9]{7,14}$'),
        code_digest bytea NOT NULL,
        attempt_count smallint NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_mfa_phone_challenge_owner CHECK (num_nonnulls(session_id, pending_signin_id) = 1),
        CONSTRAINT uq_mfa_phone_challenge_pending UNIQUE (pending_signin_id),
        CONSTRAINT fk_mfa_phone_challenge_user FOREIGN KEY (application_id, user_id)
          REFERENCES identity.users(application_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_mfa_phone_challenge_session FOREIGN KEY (application_id, user_id, session_id)
          REFERENCES auth.sessions(application_id, user_id, id) ON DELETE CASCADE,
        CONSTRAINT fk_mfa_phone_challenge_pending FOREIGN KEY (application_id, user_id, pending_signin_id)
          REFERENCES auth.mfa_pending_signins(application_id, user_id, id) ON DELETE CASCADE
      );
      CREATE INDEX idx_mfa_phone_challenges_expiry
        ON auth.mfa_phone_challenges(expires_at, challenge_id);
      CREATE UNIQUE INDEX uq_mfa_sms_phone_app
        ON auth.mfa_factors(application_id, phone_number)
        WHERE method = 'sms' AND phone_number IS NOT NULL;
    `);
  }

  async down(): Promise<void> {
    throw new Error('Verified phone ownership and MFA challenge history cannot be downgraded safely.');
  }
}
