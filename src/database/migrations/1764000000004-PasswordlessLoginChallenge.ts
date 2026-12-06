import { MigrationInterface, QueryRunner } from 'typeorm';

export class PasswordlessLoginChallenge1764000000004 implements MigrationInterface {
  name = 'PasswordlessLoginChallenge1764000000004';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE challenges.otp_challenges
        DROP CONSTRAINT IF EXISTS chk_otp_challenges_purpose;
      ALTER TABLE challenges.otp_challenges
        ADD CONSTRAINT chk_otp_challenges_purpose
        CHECK (purpose IN (
          'email-verification', 'password-reset', 'email-change',
          'username-change', 'account-unlock', 'passwordless-login'
        ));
    `);
  }

  async down(): Promise<void> {
    throw new Error('Passwordless challenge records cannot be downgraded safely.');
  }
}
