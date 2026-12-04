import { DataSource, EntityManager } from 'typeorm';
import { ScheduledJobRunner } from './scheduled-job-runner.service';

describe('ScheduledJobRunner', () => {
  const originalEnabled = process.env.SCHEDULER_ENABLED;
  const query = jest.fn();
  const transaction = jest.fn();
  const dataSource = { transaction } as unknown as DataSource;
  let runner: ScheduledJobRunner;

  beforeEach(() => {
    delete process.env.SCHEDULER_ENABLED;
    query.mockReset();
    transaction.mockReset();
    transaction.mockImplementation(async (work) =>
      work({ query } as unknown as EntityManager),
    );
    runner = new ScheduledJobRunner(dataSource);
  });

  afterAll(() => {
    if (originalEnabled === undefined) delete process.env.SCHEDULER_ENABLED;
    else process.env.SCHEDULER_ENABLED = originalEnabled;
  });

  it('runs the job inside a transaction after acquiring its advisory lock', async () => {
    query.mockResolvedValueOnce([{ acquired: true }]);
    const work = jest.fn().mockResolvedValue({ sessions: 4 });

    await runner.run('sessions', work);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('pg_try_advisory_xact_lock'),
      ['scheduled-job:sessions'],
    );
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('skips the job when another instance holds its lock', async () => {
    query.mockResolvedValueOnce([{ acquired: false }]);
    const work = jest.fn();

    await runner.run('sessions', work);

    expect(work).not.toHaveBeenCalled();
  });

  it('does not start jobs when scheduling is disabled', async () => {
    process.env.SCHEDULER_ENABLED = 'false';
    const work = jest.fn();

    await runner.run('sessions', work);

    expect(transaction).not.toHaveBeenCalled();
    expect(work).not.toHaveBeenCalled();
  });
});
