import { Global, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { RetentionJobsService } from './retention-jobs.service';
import { ScheduledJobRunner } from './scheduled-job-runner.service';

@Global()
@Module({
  imports: [ScheduleModule.forRoot()],
  providers: [ScheduledJobRunner, RetentionJobsService],
  exports: [ScheduledJobRunner],
})
export class SchedulerModule {}
