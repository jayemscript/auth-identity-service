import type { Metadata } from "next";

import { Callout, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Scheduled Runs",
  description: "Automatic cleanup schedules and data retention for sessions, security records, and events.",
};

const jobs = [
  {
    time: "Hourly at :10 UTC",
    name: "Session cleanup",
    details: "Sets deleted_at on sessions 30 days after their expiry or revocation time.",
  },
  {
    time: "Hourly at :20 UTC",
    name: "Security cleanup",
    details: "Sets deleted_at on login attempts after 30 days, lockouts 30 days after they expire, security events after 90 days, and audit logs after one year.",
  },
  {
    time: "Hourly at :55 UTC",
    name: "MFA state cleanup",
    details: "Removes expired MFA enrollments, pending sign-ins, SMS challenges, passkey ceremonies, and TOTP recovery enrollments. Recovery notifications remain until the app acknowledges delivery.",
  },
  {
    time: "Hourly at :30 UTC",
    name: "Event cleanup",
    details: "Sets deleted_at on delivered and dead webhook deliveries 90 days after completion. Pending and retryable failed deliveries are kept. Domain events are archived only after 90 days and after every referencing delivery is archived.",
  },
  {
    time: "Daily at 00:40 UTC",
    name: "Unused registration cleanup",
    details: "Sets deleted_at on never-used accounts registered through the unified endpoint at least one year ago. Accounts that existed before this release and CLI-seeded users are excluded.",
  },
];

export default function ScheduledRunsPage() {
  return (
    <DocsPage
      description="The service runs bounded cleanup jobs so expired operational records do not accumulate forever."
      title="Scheduled Runs"
    >
      <div className="space-y-10">
        <DocSection title="Automatic cleanup schedule">
          <p>Scheduled runs set deleted_at in bounded batches and retain the records and their relationships. The runner prevents the same job from overlapping across service instances, records the number of rows archived, and retries after a later scheduled run if it fails.</p>
          <div className="grid gap-3">
            {jobs.map((job) => (
              <section className="rounded-xl border border-border bg-card p-4 sm:p-5" key={job.name}>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">{job.time}</p>
                <h3 className="mt-2 text-base font-semibold text-foreground">{job.name}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{job.details}</p>
              </section>
            ))}
          </div>
        </DocSection>

        <DocSection title="Retention details">
          <p>Session retention begins at the earlier expiry or revocation time. Lockout retention begins after the lock expires. Audit log entries remain append-only except for the one-time deleted_at update. Webhook delivery retention begins when a delivery reaches a terminal `delivered` or `dead` state. Requeued deliveries clear that completion time.</p>
          <p>Existing terminal webhook records receive a new completion timestamp when the migration is applied, giving them a full 90-day retention period. Domain events remain while any pending, retryable, or retained delivery refers to them.</p>
        </DocSection>

        <DocSection title="Pause scheduled jobs">
          <p>Set `SCHEDULER_ENABLED=false` to pause cleanup jobs. Disable scheduled runs on old instances before applying the soft-delete migration, then deploy the updated service and enable cleanup again. Scheduled runs use the service database; Redis is not needed.</p>
          <Callout title="Migration required for webhook retention">
            <p>Run the database migration before enabling cleanup on an existing deployment. It adds the delivery completion timestamp used to start the retention period.</p>
          </Callout>
        </DocSection>
      </div>
    </DocsPage>
  );
}
