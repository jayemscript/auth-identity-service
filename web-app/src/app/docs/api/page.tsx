import type { Metadata } from "next";
import Link from "next/link";

import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";
import { ApiModulePagination } from "@/components/site/api-docs";

export const metadata: Metadata = {
  title: "API Reference",
  description: "Test the public Auth and Identity APIs directly with cURL or Postman.",
};

export default function ApiReferencePage() {
  return (
    <DocsPage
      description="Use the Auth and Identity endpoints directly to inspect requests, responses, and common flows without setting up a consuming backend."
      title="API Reference"
    >
      <div className="space-y-6">
        <DocSection title="Choose a module">
          <div className="grid gap-3 sm:grid-cols-2">
            <Link className="rounded-xl border border-border bg-card p-4 transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/docs/api/auth">
              <h2 className="font-semibold text-foreground">Auth</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Sign in, verify or refresh tokens, and manage sessions.</p>
            </Link>
            <Link className="rounded-xl border border-border bg-card p-4 transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/docs/api/identity">
              <h2 className="font-semibold text-foreground">Identity</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Register accounts, confirm app email proof, and check access.</p>
            </Link>
            <Link className="rounded-xl border border-border bg-card p-4 transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/docs/api/utilities">
              <h2 className="font-semibold text-foreground">Utilities</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Read useful account details and status without changing account data.</p>
            </Link>
            <Link className="rounded-xl border border-border bg-card p-4 transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/docs/api/challenges">
              <h2 className="font-semibold text-foreground">Challenges</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Follow paginated guides for identity changes, passwordless sign-in, and device verification.</p>
            </Link>
            <Link className="rounded-xl border border-border bg-card p-4 transition hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/docs/api/challenges/totp-enrollment">
              <h2 className="font-semibold text-foreground">Multi-factor authentication</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Set up an authenticator, complete MFA sign-in, and manage backup codes.</p>
            </Link>
          </div>
        </DocSection>

        <DocSection title="Send requests directly">
          <p>Use your service URL, a registered app slug, and an active app credential. Replace the sample values in each command with your own. Keep the credential private. App API requests use the headers shown here; the health check uses the deployment key and the signing-key route is public.</p>
          <CodeBlock label="App request headers">{"X-App-Id: your-app-slug\nX-API-Key: your-credential-id.your-secret\nContent-Type: application/json"}</CodeBlock>
          <p><code>X-App-Id</code> selects the app by slug. <code>X-API-Key</code> authenticates the backend and must be the active app key issued for that app. There are no per-endpoint credential scopes.</p>
          <p>For a local service, the base URL is <code>http://localhost:7000</code>. Use the app key on <code>/v1</code> routes. The deployment <code>API_KEY</code> is only for the health check; it does not authenticate app API requests.</p>
          <Callout title="Protected session requests">
            <p>Session self-service and logout also require <code>Authorization: Bearer your-access-token</code>. The token must be active and issued for the same app slug in <code>X-App-Id</code>.</p>
          </Callout>
        </DocSection>

        <DocSection title="Response format">
          <p>Successful Auth and Identity responses use a message and a data value. The public JWKS route returns a plain JSON Web Key Set.</p>
          <CodeBlock label="Successful response">{"{\n  \"message\": \"Request completed.\",\n  \"data\": {}\n}"}</CodeBlock>
          <p>Errors use the HTTP error status with a readable message. Some errors include a stable machine-readable code. Validation failures commonly return <code>400</code>, missing or invalid credentials return <code>401</code>, app or account access failures return <code>403</code>, and identity conflicts return <code>409</code>.</p>
          <CodeBlock label="Error response">{"{\n  \"statusCode\": 401,\n  \"message\": \"The API credential is invalid.\",\n  \"error\": \"Unauthorized\",\n  \"timestamp\": \"2026-12-04T08:00:00.000Z\",\n  \"path\": \"/v1/auth/login\"\n}"}</CodeBlock>
        </DocSection>

        <DocSection title="Shared rate limits">
          <p>The default is 100 requests for each route and client IP in a 60-second window. App-authenticated routes keep a separate bucket for each app. A service ceiling of 600 requests per client IP across routes also applies. A limited request returns <code>429 Too Many Requests</code> and a <code>Retry-After</code> header.</p>
          <p>See <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/rate-limiting">Rate Limiting</Link> for fixed route limits and Redis counter storage.</p>
        </DocSection>

        <DocSection title="Test with cURL or Postman">
          <p>Each endpoint page has a cURL command you can copy and run from Bash or Git Bash. To make a Postman request, choose Import, paste the cURL command, replace the same sample URL and credential values, then send the request. <a className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="https://learning.postman.com/docs/getting-started/importing-and-exporting/importing-data/" rel="noreferrer" target="_blank">Postman’s import guide</a> explains the current import flow.</p>
          <p>Start a typical account flow with the Identity guide, then continue to Auth for sign-in. The module pages explain the order and expected values between requests.</p>
        </DocSection>

        <ApiModulePagination next={{ title: "Auth module", href: "/docs/api/auth" }} />
      </div>
    </DocsPage>
  );
}
