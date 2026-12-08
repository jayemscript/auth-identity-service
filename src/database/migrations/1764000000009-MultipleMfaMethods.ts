import { MigrationInterface, QueryRunner } from 'typeorm';

export class MultipleMfaMethods1764000000009 implements MigrationInterface {
  name = 'MultipleMfaMethods1764000000009';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE auth.mfa_factors
        DROP CONSTRAINT uq_mfa_factors_app_user,
        ADD CONSTRAINT uq_mfa_factors_app_user_method
          UNIQUE (application_id, user_id, method);
    `);
  }

  async down(): Promise<void> {
    throw new Error('Multiple active MFA methods cannot be downgraded safely.');
  }
}
