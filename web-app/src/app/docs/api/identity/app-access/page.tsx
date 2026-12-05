import type { Metadata } from "next";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "App Access API",
  description: "Check whether a user has an active grant and account for an app.",
};

export default function AppAccessApiPage() {
  return (
    <DocsPage
      description="Check an existing user ID against the app selected by X-App-Id. This route is part of the Identity API."
      title="App Access Check"
    >
      <div className="space-y-6">
        <Callout title="Where this fits">
          <p>Call this after registration or when a consuming app needs to confirm access. The result checks the active app, user account status, ban status, and active user grant. It does not issue an access token or confirm this app's email proof. Sign-in can still require email verification before a session is issued.</p>
        </Callout>

        <ApiEndpoint
          id="app-access-check"
          method="POST"
          path="/v1/app-access/check"
          title="Check app access"
          summary="Return whether a user is currently permitted to access the active app named in X-App-Id."
          authorization="App credential with app-access:check, or the shared API_KEY fallback. No user Bearer token is required."
          request="Send the user ID returned by registration or stored by the consuming app."
          requestExample={`{
  "userId": "replace-with-user-id"
}`}
          requestFields={[
            { field: "userId", example: "replace-with-user-id", description: "The identity service's user ID. It is checked as supplied against an active user grant for the app in X-App-Id." },
          ]}
          responseStatus={201}
          response={`{
  "message": "This user can access the app.",
  "data": { "allowed": true }
}`}
          errors={["400 · userId is missing or invalid.", "401 · The app credential is missing or invalid.", "403 · The credential lacks app-access:check.", "429 · The shared rate limit was reached."]}
          rateLimit="100 per route and client IP each 60 seconds, plus the 600 per-IP service ceiling."
          curl={`curl --request POST 'http://localhost:7000/v1/app-access/check' \\
  --header 'X-App-Id: your-app-slug' \\
  --header 'X-API-Key: your-credential-id.your-secret' \\
  --header 'Content-Type: application/json' \\
  --data '{"userId":"replace-with-user-id"}'`}
        />

        <ApiModulePagination
          previous={{ title: "Identity API", href: "/docs/api/identity" }}
          next={{ title: "Challenges API", href: "/docs/api/challenges" }}
        />
      </div>
    </DocsPage>
  );
}
