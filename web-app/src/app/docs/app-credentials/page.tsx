import type { Metadata } from "next";

import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Issuing Credentials for Apps",
  description: "Issue, scope, store, and revoke app API credentials.",
};

export default function AppCredentialsPage() {
  return (
    <DocsPage
      description="Give each consuming backend its own app-bound credential, with only the scopes it needs."
      title="Issuing Credentials for Apps"
    >
      <div className="space-y-10">
        <DocSection title="The starter credential">
          <p><code>bootstrap_apps</code> registers each app and issues its starter credential in the same database transaction. The command prints the app slug and full <code>&lt;credential-id&gt;.&lt;secret&gt;</code> once after commit. Save the value in the consuming backend’s private secret store at that time.</p>
          <p>Starter scopes cover sign-in, token verification and refresh, session self-service, app-access checks, and account registration. Prefer a separate scoped credential for each consuming backend so you can limit access and revoke it independently. The service-wide `API_KEY` also works as a fallback, but it applies across apps and bypasses per-credential scopes.</p>
        </DocSection>

        <DocSection title="Issue a scoped credential">
          <p>Run the Make target from the repository root. Provide the registered app slug, a descriptive credential name, and the comma-separated scopes the backend needs.</p>
          <CodeBlock label="Terminal">{"make issue-app-credential APP_SLUG=public-ecommerce-web CREDENTIAL_NAME=customer-bff SCOPES=auth:login,tokens:verify,tokens:refresh,sessions:read:self,sessions:revoke:self"}</CodeBlock>
          <p>Add `EXPIRES_AT` when the credential should expire. Use an ISO date-time that includes its time zone.</p>
          <CodeBlock label="Optional expiry">{"make issue-app-credential APP_SLUG=public-ecommerce-web CREDENTIAL_NAME=temporary-worker SCOPES=tokens:verify EXPIRES_AT=2027-01-01T00:00:00Z"}</CodeBlock>
          <Callout title="Copy the result when it is printed">
            <p>The service stores a hash of the secret and shows the complete `id.secret` value only once. If it is lost, issue a replacement credential and revoke the old one.</p>
          </Callout>
        </DocSection>

        <DocSection title="Choose the minimum scopes">
          <p>Common scopes include `auth:login`, `tokens:verify`, `tokens:refresh`, `sessions:read:self`, `sessions:revoke:self`, and `app-access:check`. Registration accepts `users:register` or `users:create`. Confirming an email for an app requires `users:verify-email`.</p>
          <p>Store separate credentials for distinct backends when they need different access. This lets you rotate or revoke one backend without affecting the others.</p>
        </DocSection>

        <DocSection title="Rotate credentials in production">
          <p>Rotate app credentials regularly using a schedule your team can maintain. Issue a replacement, update the consuming backend's secret store, confirm it works, and then revoke the old credential. This limits the time a stolen, reused, or leaked key remains useful.</p>
          <Callout title="Rotate immediately after suspected exposure">
            <p>If a credential may have been shared or accessed by someone else, issue a replacement and revoke the exposed credential as soon as the consuming app is updated. Keep app credentials on the server; never ship them in browser code.</p>
          </Callout>
        </DocSection>

        <DocSection title="Revoke a credential">
          <p>Use the credential ID portion before the dot. Revocation takes effect for requests using that credential.</p>
          <CodeBlock label="Terminal">{"make revoke-app-credential APP_SLUG=public-ecommerce-web CREDENTIAL_ID=<credential-id>"}</CodeBlock>
        </DocSection>
      </div>
    </DocsPage>
  );
}
