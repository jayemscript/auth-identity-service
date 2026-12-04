import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

export type ScheduledJobResult = Readonly<Record<string, number>>;
export type ScheduledJobWork = (
  manager: EntityManager,
) => Promise<ScheduledJobResult>;

@Injectable()
export class ScheduledJobRunner {
  private readonly logger = new Logger(ScheduledJobRunner.name);

  constructor(private readonly dataSource: DataSource) {}

  async run(jobName: string, work: ScheduledJobWork): Promise<void> {
    if (process.env.SCHEDULER_ENABLED?.trim().toLowerCase() === 'false') return;

    try {
      let result: ScheduledJobResult | undefined;
      const acquired = await this.dataSource.transaction(async (manager) => {
        const [lock] = await manager.query(
          `SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS acquired`,
          [`scheduled-job:${jobName}`],
        );
        if (!lock?.acquired) return false;

        result = await work(manager);
        return true;
      });

      if (acquired)
        this.logger.log(
          `Scheduled job ${jobName} completed: ${JSON.stringify(result ?? {})}`,
        );
    } catch (error) {
      this.logger.error(
        `Scheduled job ${jobName} failed and will retry on its next run.`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
