import type { Metadata } from "next";

import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Rate Limiting",
  description: "Service-wide request limits, app credential overrides, and optional Redis counters.",
};

export default function RateLimitingPage() {
  return (
    <DocsPage
      description="The service limits request traffic by default. Trusted app backends can optionally adjust their own route limits with a scoped credential."
      title="Rate Limiting"
    >
      <div className="space-y-10">
        <DocSection title="Default request limits">
          <p>Every API route has a fixed 60-second request window. The per-route default is 100 requests for each client IP. On app-authenticated routes, the counter is also separated by the verified app, so one app does not use another app’s route allowance.</p>
          <p>A service-wide ceiling allows up to 600 requests per client IP across all routes in each 60-second window. This also limits traffic that has not passed app credential checks. Health and JWKS requests use the normal per-route default and the service-wide ceiling.</p>
        </DocSection>

        <DocSection title="Optional app-specific limit overrides">
          <p>`RATE_LIMITER=false` is the default. It keeps the default limits active and rejects requests that include a `rate-limit` header. Set `RATE_LIMITER=true` to allow an app backend to set a route limit from 1 to 300 requests per 60 seconds.</p>
          <p>The request must use an app-issued credential with the `rate-limit:override` scope. The header cannot be used with the shared service `API_KEY`. A malformed or repeated header returns `400`, and a credential without the scope returns `403`.</p>
          <CodeBlock label="Request header">{"X-App-Id: public-ecommerce-web\nX-API-Key: <credential-id>.<secret>\nrate-limit: 150"}</CodeBlock>
          <p>The override changes the limit for that app and route in the current window. Changing the number or rotating the credential does not reset the counter. The 600-request service-wide ceiling still applies.</p>
          <p>Add `rate-limit:override` when issuing a credential to a trusted backend that needs this control.</p>
          <CodeBlock label="Issue a credential with the override scope">{"make issue-app-credential APP_SLUG=public-ecommerce-web CREDENTIAL_NAME=trusted-bff SCOPES=auth:login,rate-limit:override"}</CodeBlock>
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
