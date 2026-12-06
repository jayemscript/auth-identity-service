import { MigrationInterface, QueryRunner } from 'typeorm';

export class AccountUnlockChallenge1764000000002 implements MigrationInterface {
  name = 'AccountUnlockChallenge1764000000002';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE security.account_lockouts
        DROP CONSTRAINT IF EXISTS account_lockouts_application_id_unlocked_by_user_id_fkey;
      ALTER TABLE security.account_lockouts
        DROP COLUMN IF EXISTS unlocked_by_user_id;

      ALTER TABLE challenges.otp_challenges
        DROP CONSTRAINT IF EXISTS otp_challenges_purpose_check;
      ALTER TABLE challenges.otp_challenges
        ADD CONSTRAINT chk_otp_challenges_purpose
        CHECK (purpose IN (
          'email-verification', 'password-reset', 'email-change',
          'username-change', 'account-unlock'
        ));
    `);
  }

  async down(): Promise<void> {
    throw new Error('Account unlock cannot be reverted without losing unlock history and account-unlock challenge records.');
  }
}
