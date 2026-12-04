import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ScheduledJobRunner } from '../../src/modules/scheduler/scheduled-job-runner.service';
import { RetentionJobsService } from '../../src/modules/scheduler/retention-jobs.service';
import { readE2EConfig } from './support/config';

describe('scheduled soft-delete cleanup', () => {
  const config = readE2EConfig();
  const previousSchedulerSetting = process.env.SCHEDULER_ENABLED;
  let dataSource: DataSource;
  let jobs: RetentionJobsService;
  let applicationId: string;

  beforeAll(async () => {
    process.env.SCHEDULER_ENABLED = 'true';
    dataSource = new DataSource({
      type: 'postgres',
      host: config.db.host,
      port: config.db.port,
      username: config.db.user,
      password: config.db.password,
      database: config.db.database,
      ssl: false,
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    jobs = new RetentionJobsService(new ScheduledJobRunner(dataSource));
    const [app] = await dataSource.query(
      'SELECT id FROM apps.applications WHERE slug = $1',
      [config.eventAppSlug],
    );
    applicationId = app.id;
  });

  afterAll(async () => {
    if (previousSchedulerSetting === undefined)
      delete process.env.SCHEDULER_ENABLED;
    else process.env.SCHEDULER_ENABLED = previousSchedulerSetting;
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('archives only eligible accounts and preserves rows and grants across reruns', async () => {
    const oldUnusedId = randomUUID();
    const oldUsedId = randomUUID();
    const recentId = randomUUID();
    const legacyRegistrationId = randomUUID();
    const yearMs = 365 * 24 * 60 * 60 * 1000;
    const users = [
      { id: oldUnusedId, name: 'Old unused', email: `${oldUnusedId}@example.test`, createdAt: new Date(Date.now() - 2 * yearMs), firstLoginAt: null, eligible: true },
      { id: oldUsedId, name: 'Old used', email: `${oldUsedId}@example.test`, createdAt: new Date(Date.now() - 2 * yearMs), firstLoginAt: new Date(Date.now() - yearMs), eligible: true },
      { id: recentId, name: 'Recent', email: `${recentId}@example.test`, createdAt: new Date(Date.now() - 3 * 30 * 24 * 60 * 60 * 1000), firstLoginAt: null, eligible: true },
      { id: legacyRegistrationId, name: 'Legacy registration', email: `${legacyRegistrationId}@example.test`, createdAt: new Date(Date.now() - 2 * yearMs), firstLoginAt: null, eligible: false },
    ];

    for (const user of users) {
      await dataSource.query(
        `INSERT INTO identity.users (id,name,email,created_at,first_login_at)
         VALUES ($1,$2,$3,$4,$5)`,
        [user.id, user.name, user.email, user.createdAt, user.firstLoginAt],
      );
      await dataSource.query(
        `INSERT INTO identity.user_configs
           (id,user_id,creation_source,registration_cleanup_eligible)
         VALUES (gen_random_uuid(),$1,'registration',$2)`,
        [user.id, user.eligible],
      );
      await dataSource.query(
        `INSERT INTO identity.user_application_access
           (id,user_id,application_id,status,grant_source)
         VALUES (gen_random_uuid(),$1,$2,'active','registration')`,
        [user.id, applicationId],
      );
    }

    await jobs.archiveUnusedRegistrations();
    const [archived] = await dataSource.query(
      `SELECT u.deleted_at, count(g.id)::int AS grants
       FROM identity.users u
       JOIN identity.user_application_access g ON g.user_id = u.id
       WHERE u.id = $1 GROUP BY u.id`,
      [oldUnusedId],
    );
    expect(archived.deleted_at).toBeTruthy();
    expect(archived.grants).toBe(1);
    const firstDeletedAt = new Date(archived.deleted_at).toISOString();

    await jobs.archiveUnusedRegistrations();
    const results = await dataSource.query(
      `SELECT id, deleted_at, first_login_at FROM identity.users
       WHERE id = ANY($1::text[])`,
      [[oldUnusedId, oldUsedId, recentId, legacyRegistrationId]],
    );
    type UserState = { id: string; deleted_at: Date | null; first_login_at: Date | null };
    const byId = new Map<string, UserState>();
    for (const row of results as UserState[]) byId.set(row.id, row);
    expect(byId.size).toBe(4);
    expect(new Date(byId.get(oldUnusedId)!.deleted_at!).toISOString()).toBe(firstDeletedAt);
    expect(byId.get(oldUsedId)?.deleted_at).toBeNull();
    expect(byId.get(recentId)?.deleted_at).toBeNull();
    expect(byId.get(legacyRegistrationId)?.deleted_at).toBeNull();
  });

  it('does not archive an account while sign-in holds its row lock and records first login', async () => {
    const userId = randomUUID();
    await dataSource.query(
      `INSERT INTO identity.users (id,name,email,created_at)
       VALUES ($1,'Concurrent login',$2,now() - interval '2 years')`,
      [userId, `${userId}@example.test`],
    );
    await dataSource.query(
      `INSERT INTO identity.user_configs
         (id,user_id,creation_source,registration_cleanup_eligible)
       VALUES (gen_random_uuid(),$1,'registration',true)`,
      [userId],
    );
    const login = dataSource.createQueryRunner();
    await login.connect();
    await login.startTransaction();
    try {
      const [locked] = await login.query(
        `SELECT id FROM identity.users
         WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [userId],
      );
      expect(locked.id).toBe(userId);
      await jobs.archiveUnusedRegistrations();
      await login.query(
        `UPDATE identity.users SET first_login_at = COALESCE(first_login_at,now())
         WHERE id = $1 AND deleted_at IS NULL`,
        [userId],
      );
      await login.commitTransaction();
    } catch (error) {
      await login.rollbackTransaction();
      throw error;
    } finally {
      await login.release();
    }
    await jobs.archiveUnusedRegistrations();
    const [state] = await dataSource.query(
      'SELECT first_login_at,deleted_at FROM identity.users WHERE id = $1',
      [userId],
    );
    expect(state.first_login_at).toBeTruthy();
    expect(state.deleted_at).toBeNull();
  });

  it('keeps pending and retryable deliveries and their events, and permits only audit archival', async () => {
    const endpoint = await dataSource.query(
      `INSERT INTO events.webhook_endpoints
         (application_id,endpoint_key,url,event_types,secret_reference)
       VALUES ($1,$2,'https://example.test/hook',ARRAY['user.created'],'test-secret')
       RETURNING id`,
      [applicationId, `retention-${randomUUID()}`],
    );
    const mixedEndpoint = await dataSource.query(
      `INSERT INTO events.webhook_endpoints
         (application_id,endpoint_key,url,event_types,secret_reference)
       VALUES ($1,$2,'https://example.test/second-hook',ARRAY['user.created'],'test-secret')
       RETURNING id`,
      [applicationId, `retention-mixed-${randomUUID()}`],
    );
    const eventIds: Record<string, string> = {};
    for (const kind of ['terminal', 'pending', 'retryable']) {
      const [event] = await dataSource.query(
        `INSERT INTO events.domain_events
           (application_id,event_type,aggregate_type,aggregate_id,payload,created_at)
         VALUES ($1,'user.created','user',$2,'{}'::jsonb,now() - interval '100 days')
         RETURNING id`,
        [applicationId, kind],
      );
      eventIds[kind] = event.id;
      const status = kind === 'terminal' ? 'delivered' : kind === 'retryable' ? 'failed' : 'pending';
      const [delivery] = await dataSource.query(
        `INSERT INTO events.webhook_deliveries
           (application_id,endpoint_id,event_id,status,created_at)
         VALUES ($1,$2,$3,'pending',now() - interval '100 days')
         RETURNING id`,
        [applicationId, endpoint[0].id, event.id],
      );
      if (status !== 'pending') {
        await dataSource.query(
          'UPDATE events.webhook_deliveries SET status = $1 WHERE id = $2',
          [status, delivery.id],
        );
      }
      if (status === 'delivered')
        await dataSource.query(
          `UPDATE events.webhook_deliveries
           SET finished_at = now() - interval '100 days' WHERE id = $1`,
          [delivery.id],
        );
    }
    const [mixedDelivery] = await dataSource.query(
      `INSERT INTO events.webhook_deliveries
         (application_id,endpoint_id,event_id,status,created_at)
       VALUES ($1,$2,$3,'pending',now() - interval '100 days') RETURNING id`,
      [applicationId, mixedEndpoint[0].id, eventIds.pending],
    );
    await dataSource.query(
      `UPDATE events.webhook_deliveries SET status = 'delivered' WHERE id = $1`,
      [mixedDelivery.id],
    );
    await dataSource.query(
      `UPDATE events.webhook_deliveries
       SET finished_at = now() - interval '100 days' WHERE id = $1`,
      [mixedDelivery.id],
    );

    const [audit] = await dataSource.query(
      `INSERT INTO security.audit_logs(application_id,action,outcome,created_at)
       VALUES ($1,'retention-test','success',now() - interval '400 days')
       RETURNING id`,
      [applicationId],
    );
    await jobs.cleanupEvents();
    await jobs.cleanupSecurityHistory();

    const deliveries = await dataSource.query(
      `SELECT event_id,status,deleted_at FROM events.webhook_deliveries
       WHERE event_id = ANY($1::uuid[])`,
      [Object.values(eventIds)],
    );
    type DeliveryState = { event_id: string; status: string; deleted_at: Date | null };
    const terminalDelivery = (deliveries as DeliveryState[]).find(
      (delivery) => delivery.event_id === eventIds.terminal,
    );
    const mixedRows = (deliveries as DeliveryState[]).filter(
      (delivery) => delivery.event_id === eventIds.pending,
    );
    const pendingDelivery = mixedRows.find((delivery) => delivery.status === 'pending');
    const retryableDelivery = (deliveries as DeliveryState[]).find(
      (delivery) => delivery.event_id === eventIds.retryable,
    );
    expect(terminalDelivery?.deleted_at).toBeTruthy();
    expect(pendingDelivery?.deleted_at).toBeNull();
    expect(mixedRows.find((delivery) => delivery.status === 'delivered')?.deleted_at).toBeTruthy();
    expect(retryableDelivery?.deleted_at).toBeNull();
    const retainedEvents = await dataSource.query(
      `SELECT id,deleted_at FROM events.domain_events WHERE id = ANY($1::uuid[])`,
      [Object.values(eventIds)],
    );
    type EventState = { id: string; deleted_at: Date | null };
    const eventById = new Map<string, EventState>();
    for (const event of retainedEvents as EventState[]) eventById.set(event.id, event);
    expect(eventById.get(eventIds.terminal)?.deleted_at).toBeTruthy();
    expect(eventById.get(eventIds.pending)?.deleted_at).toBeNull();
    expect(eventById.get(eventIds.retryable)?.deleted_at).toBeNull();

    const [archivedAudit] = await dataSource.query(
      'SELECT deleted_at FROM security.audit_logs WHERE id = $1',
      [audit.id],
    );
    expect(archivedAudit.deleted_at).toBeTruthy();
    await expect(
      dataSource.query(
        `UPDATE security.audit_logs SET action = 'mutated' WHERE id = $1`,
        [audit.id],
      ),
    ).rejects.toThrow(/append-only/i);
  });
});
