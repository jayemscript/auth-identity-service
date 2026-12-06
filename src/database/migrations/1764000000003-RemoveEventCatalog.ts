import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveEventCatalog1764000000003 implements MigrationInterface {
  name = 'RemoveEventCatalog1764000000003';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE events.domain_events
        DROP CONSTRAINT IF EXISTS domain_events_event_type_fkey;

      DROP TRIGGER IF EXISTS trg_validate_webhook_event_types
        ON events.webhook_endpoints;
      DROP FUNCTION IF EXISTS events.validate_webhook_event_types();
      DROP TABLE IF EXISTS events.event_catalog;
    `);
  }

  async down(): Promise<void> {
    throw new Error('The event catalog removal is forward-only.');
  }
}
