import { EntityManager } from 'typeorm';
import {
  ScheduledJobRunner,
  ScheduledJobWork,
} from './scheduled-job-runner.service';
import { RetentionJobsService } from './retention-jobs.service';

describe('RetentionJobsService', () => {
  const query = jest.fn();
  const run = jest.fn(
    async (_jobName: string, work: ScheduledJobWork) =>
      work({ query } as unknown as EntityManager),
  );
  let jobs: RetentionJobsService;

  beforeEach(() => {
    query.mockReset().mockResolvedValue([{ archived_count: 0 }]);
    run.mockClear();
    jobs = new RetentionJobsService({ run } as unknown as ScheduledJobRunner);
  });

  it('cleans expired sessions in bounded batches', async () => {
    query.mockResolvedValue(
      Array.from({ length: 20 }, () => [{ archived_count: 500 }]).flat(),
    );

    await jobs.cleanupSessions();

    expect(run).toHaveBeenCalledWith(
      'cleanup-expired-sessions',
      expect.any(Function),
    );
    expect(query).toHaveBeenCalledTimes(20);
    expect(query.mock.calls[0][0]).toContain('FROM auth.sessions');
    expect(query.mock.calls[0][0]).toContain('FOR UPDATE SKIP LOCKED');
    expect(query.mock.calls[0][0]).toContain("interval '30 days'");
    expect(query.mock.calls[0][0]).toContain('SET deleted_at = now()');
    expect(query.mock.calls[0][0]).not.toContain('DELETE FROM');
  });

  it('cleans security records and scopes the append-only audit cleanup', async () => {
    await jobs.cleanupSecurityHistory();

    expect(run).toHaveBeenCalledWith(
      'cleanup-security-history',
      expect.any(Function),
    );
    expect(query).toHaveBeenCalledTimes(5);
    expect(query.mock.calls.map(([statement]) => statement).join('\n')).toContain(
      'security.login_attempts',
    );
    expect(query.mock.calls.map(([statement]) => statement).join('\n')).toContain(
      'security.account_lockouts',
    );
    expect(query.mock.calls.map(([statement]) => statement).join('\n')).toContain(
      'security.security_events',
    );
    expect(query).toHaveBeenCalledWith(
      "SELECT set_config('app.audit_retention_cleanup', 'true', true)",
    );
    expect(query.mock.calls.map(([statement]) => statement).join('\n')).toContain(
      "interval '365 days'",
    );
    expect(query.mock.calls.map(([statement]) => statement).join('\n')).toContain(
      'SET deleted_at = now()',
    );
  });

  it('archives terminal deliveries and old events after every delivery is archived', async () => {
    await jobs.cleanupEvents();

    expect(run).toHaveBeenCalledWith(
      'cleanup-domain-events',
      expect.any(Function),
    );
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][0]).toContain('events.webhook_deliveries');
    expect(query.mock.calls[0][0]).toContain("status IN ('delivered', 'dead')");
    expect(query.mock.calls[1][0]).toContain('events.domain_events');
    expect(query.mock.calls[1][0]).toContain('NOT EXISTS');
    expect(query.mock.calls[1][0]).toContain('delivery.deleted_at IS NULL');
  });

  it('archives only eligible never-used registration accounts using locked bounded batches', async () => {
    await jobs.archiveUnusedRegistrations();

    expect(run).toHaveBeenCalledWith(
      'archive-unused-registrations',
      expect.any(Function),
    );
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('configs.registration_cleanup_eligible');
    expect(query.mock.calls[0][0]).toContain("interval '1 year'");
    expect(query.mock.calls[0][0]).toContain('users.first_login_at IS NULL');
    expect(query.mock.calls[0][0]).toContain('FOR UPDATE OF users SKIP LOCKED');
    expect(query.mock.calls[0][0]).toContain('LIMIT $1');
    expect(query.mock.calls[0][0]).toContain('SET deleted_at = now()');
    expect(query.mock.calls[0][0]).not.toContain('DELETE FROM');
  });
});
