import { MigrationInterface, QueryRunner } from 'typeorm';

export class DeviceVerificationChallenge1764000000005 implements MigrationInterface {
  name = 'DeviceVerificationChallenge1764000000005';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE challenges.otp_challenges
        DROP CONSTRAINT IF EXISTS chk_otp_challenges_purpose;
      ALTER TABLE challenges.otp_challenges
        ADD CONSTRAINT chk_otp_challenges_purpose
        CHECK (purpose IN (
          'email-verification', 'password-reset', 'email-change',
          'username-change', 'account-unlock', 'passwordless-login',
          'device-verification'
        ));

      ALTER TABLE security.user_devices
        ADD COLUMN IF NOT EXISTS verified_credential_version bigint NULL;
    `);
  }

  async down(): Promise<void> {
    throw new Error('Device verification history cannot be downgraded safely.');
  }
}
