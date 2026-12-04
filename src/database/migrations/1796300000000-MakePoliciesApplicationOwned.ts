import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakePoliciesApplicationOwned1796300000000 implements MigrationInterface {
  name = 'MakePoliciesApplicationOwned1796300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_application_policy_immutable ON apps.application_policy_entries;
      DROP TRIGGER IF EXISTS trg_validate_global_policy ON system.settings;
      DROP TRIGGER IF EXISTS trg_validate_app_policy ON apps.application_policy_entries;
      DROP FUNCTION IF EXISTS apps.reject_application_policy_mutation();
      DROP TABLE system.settings;

      ALTER TABLE identity.user_configs
        DROP COLUMN is_superadmin,
        DROP COLUMN can_create_users;
      ALTER TABLE identity.user_application_access
        ADD COLUMN email_verified_at timestamptz;
      UPDATE identity.user_application_access access
        SET email_verified_at = users.email_verified_at
        FROM identity.users users
        WHERE users.id = access.user_id AND users.email_verified = true;

      ALTER TABLE system.policy_definitions
        ALTER COLUMN scope SET DEFAULT 'application';
      UPDATE system.policy_definitions SET scope = 'application';
      DELETE FROM apps.application_policy_entries WHERE key = 'step_up.auth';
      DELETE FROM system.policy_definitions WHERE key = 'step_up.auth';

      UPDATE apps.application_policy_entries SET value = '"any"'::jsonb
        WHERE key = 'registration.mode' AND value = '"hybrid"'::jsonb;
      UPDATE apps.application_policy_entries SET value = '"disabled"'::jsonb
        WHERE key = 'registration.mode' AND value IN ('"operator_only"'::jsonb, '"invite_only"'::jsonb);
      UPDATE apps.application_policy_entries SET value = '"email_verification"'::jsonb
        WHERE key = 'account.approval' AND value = '"admin_approval"'::jsonb;

      DELETE FROM system.policy_allowed_values
        WHERE policy_key IN ('registration.mode', 'account.approval', 'auth.methods');
      INSERT INTO system.policy_allowed_values(policy_key, value)
        SELECT 'registration.mode', value FROM jsonb_array_elements('["public","any","disabled"]');
      INSERT INTO system.policy_allowed_values(policy_key, value)
        SELECT 'account.approval', value FROM jsonb_array_elements('["auto_approve","email_verification"]');
      INSERT INTO system.policy_allowed_values(policy_key, value)
        SELECT 'auth.methods', value FROM jsonb_array_elements('["password","magic_link","passkey","oauth","any","face_id","device_finger_print","device_passcode"]');
      UPDATE system.policy_definitions SET default_value = '"disabled"'::jsonb
        WHERE key = 'registration.mode';
      UPDATE system.policy_definitions SET default_value = '"auto_approve"'::jsonb
        WHERE key = 'account.approval';

      CREATE UNIQUE INDEX uq_apps_application_name_ci ON apps.applications(lower(name));
    `);
    await queryRunner.query(`
      CREATE FUNCTION apps.reject_application_policy_mutation()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'INSERT' THEN RETURN NEW; END IF;
        RAISE EXCEPTION 'Application policy entries are immutable';
      END $$;
      CREATE TRIGGER trg_application_policy_immutable
        BEFORE INSERT OR UPDATE OR DELETE ON apps.application_policy_entries
        FOR EACH ROW EXECUTE FUNCTION apps.reject_application_policy_mutation();

      CREATE TRIGGER trg_validate_app_policy BEFORE INSERT OR UPDATE ON apps.application_policy_entries
        FOR EACH ROW EXECUTE FUNCTION system.validate_policy_value();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_application_policy_immutable ON apps.application_policy_entries;
      DROP TRIGGER IF EXISTS trg_validate_app_policy ON apps.application_policy_entries;
      DROP FUNCTION IF EXISTS apps.reject_application_policy_mutation();
      DROP INDEX IF EXISTS apps.uq_apps_application_name_ci;

      ALTER TABLE system.policy_definitions ALTER COLUMN scope DROP DEFAULT;
      UPDATE system.policy_definitions SET scope = 'deployment'
        WHERE key IN ('token.refresh_rotation', 'risk.lockout_threshold', 'risk.lockout_duration_minutes');
      INSERT INTO system.policy_definitions(key,value_type,scope,default_value,availability)
        VALUES ('step_up.auth','string','deployment','"off"','unavailable')
        ON CONFLICT (key) DO NOTHING;
      INSERT INTO system.policy_allowed_values(policy_key,value)
        SELECT 'step_up.auth', value FROM jsonb_array_elements('["off","admin_actions","billing_and_security","always"]')
        ON CONFLICT DO NOTHING;

      ALTER TABLE identity.user_configs
        ADD COLUMN is_superadmin boolean NOT NULL DEFAULT false,
        ADD COLUMN can_create_users boolean NOT NULL DEFAULT false;
      ALTER TABLE identity.user_application_access DROP COLUMN email_verified_at;
      CREATE TABLE system.settings (
        id uuid PRIMARY KEY,
        application_id uuid REFERENCES apps.applications(id) ON DELETE CASCADE,
        key text NOT NULL,
        value jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX uq_settings_global ON system.settings(key) WHERE application_id IS NULL;
      CREATE UNIQUE INDEX uq_settings_application ON system.settings(application_id, key) WHERE application_id IS NOT NULL;
      CREATE TRIGGER trg_validate_global_policy BEFORE INSERT OR UPDATE ON system.settings
        FOR EACH ROW EXECUTE FUNCTION system.validate_policy_value();
      CREATE TRIGGER trg_validate_app_policy BEFORE INSERT OR UPDATE ON apps.application_policy_entries
        FOR EACH ROW EXECUTE FUNCTION system.validate_policy_value();
      CREATE TRIGGER trg_application_policy_immutable
        BEFORE INSERT OR UPDATE OR DELETE ON apps.application_policy_entries
        FOR EACH ROW EXECUTE FUNCTION apps.reject_application_policy_mutation();
    `);
  }
}
