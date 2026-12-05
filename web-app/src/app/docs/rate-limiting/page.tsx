import type { Metadata } from "next";

import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Rate Limiting",
  description: "Shared request limits and optional Redis counter storage.",
};

export default function RateLimitingPage() {
  return (
    <DocsPage
      description="The service applies the same request limits to every app."
      title="Rate Limiting"
    >
      <div className="space-y-10">
        <DocSection title="Default request limits">
          <p>Every API route has a fixed 60-second request window. The per-route default is 100 requests for each client IP. On app-authenticated routes, the counter is also separated by the verified app, so one app does not use another app’s route allowance.</p>
          <p>A service-wide ceiling allows up to 600 requests per client IP across all routes in each 60-second window. This also limits traffic that has not passed app credential checks. Health and JWKS requests use the normal per-route default and the service-wide ceiling.</p>
        </DocSection>

        <DocSection title="Limit responses">
          <p>When a counter reaches its limit, the service returns `429 Too Many Requests` with `Retry-After` set to the number of seconds until that counter resets. The window starts with the first request and does not extend when requests are rejected.</p>
        </DocSection>

        <DocSection title="Counter storage">
          <p>Redis is optional. When `REDIS_URL` points to an available Redis server, the service shares counters across instances. If Redis is absent or unavailable, counters use process memory and each instance enforces its own allowance.</p>
          <Callout title="A counter can restart when storage changes">
            <p>When the service switches between Redis and process memory, callers can receive a fresh allowance. Redis is not required for startup or readiness.</p>
          </Callout>
        </DocSection>
      </div>
    </DocsPage>
  );
}
