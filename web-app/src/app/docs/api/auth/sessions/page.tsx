import type { Metadata } from "next";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

const bearerHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Authorization: Bearer your-access-token'";
const defaultLimit = "100 per route and client IP each 60 seconds, plus the 600 per-IP service ceiling.";

export const metadata: Metadata = {
  title: "Auth Sessions API",
  description: "List, inspect, and revoke the signed-in user's sessions for this app.",
};

export default function AuthSessionsApiPage() {
  return (
    <DocsPage
      description="Session endpoints act only on the signed-in user's sessions for the app in X-App-Id. Each request needs the app credential and that app's access token."
      title="Auth Sessions API"
    >
      <div className="space-y-8">
        <Callout title="Session token requirement">
          <p>Send <code>Authorization: Bearer access-token</code> together with <code>X-App-Id</code> and <code>X-API-Key</code>. The access token audience must match the app slug, and the service checks that the session, user, and app grant are still active. Refresh tokens cannot access session routes.</p>
        </Callout>

        <ApiEndpoint
          id="list-sessions"
          method="GET"
          path="/v1/sessions"
          title="List your sessions"
          summary="List the current user's sessions in the selected app. Results are ordered newest first."
          authorization="App credential with sessions:read:self and a matching Authorization: Bearer access token."
          request={'Query: limit (1–100, default 20), offset (default 0), status (active | revoked | expired | all, default active).'}
          responseStatus={200}
          response={`{
  "message": "Here are your sessions.",
  "data": [
    {
      "id": "session-id",
      "status": "active",
      "createdAt": "<ISO date-time>",
      "lastRefreshAt": "<ISO date-time or null>",
      "idleExpiresAt": "<ISO date-time>",
      "hardExpiresAt": "<ISO date-time>"
    }
  ]
}`}
          errors={["400 · limit, offset, or status is outside the allowed values.", "401 · The credential, access token, or active session is invalid.", "403 · The credential lacks sessions:read:self or the token belongs to another app.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request GET 'http://localhost:7000/v1/sessions?limit=20&offset=0&status=active' \\
  ${bearerHeaders}`}
        />

        <ApiEndpoint
          id="get-session"
          method="GET"
          path="/v1/sessions/:sessionId"
          title="Get one of your sessions"
          summary="Return one session only when it belongs to the signed-in user and current app."
          authorization="App credential with sessions:read:self and a matching Authorization: Bearer access token."
          request="Path sessionId. No body or query parameters."
          responseStatus={200}
          response={`{
  "message": "Here are the session details.",
  "data": {
    "id": "session-id",
    "status": "active",
    "createdAt": "<ISO date-time>",
    "lastRefreshAt": null,
    "idleExpiresAt": "<ISO date-time>",
    "hardExpiresAt": "<ISO date-time>"
  }
}`}
          errors={["401 · The credential, access token, or active session is invalid.", "403 · The credential lacks sessions:read:self or the token belongs to another app.", "404 · The session does not belong to the signed-in user in this app.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request GET 'http://localhost:7000/v1/sessions/replace-with-session-id' \\
  ${bearerHeaders}`}
        />

        <ApiEndpoint
          id="revoke-all-sessions"
          method="DELETE"
          path="/v1/sessions"
          title="Revoke all your sessions in this app"
          summary="Revoke every session for the signed-in user in the selected app that is not already marked revoked. Sessions in other apps are unaffected."
          authorization="App credential with sessions:revoke:self and a matching Authorization: Bearer access token."
          request="No body or query parameters."
          responseStatus={200}
          response={`{
  "message": "You have been signed out from all sessions in this app.",
  "data": { "revoked": 2 }
}`}
          errors={["401 · The credential, access token, or active session is invalid.", "403 · The credential lacks sessions:revoke:self or the token belongs to another app.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request DELETE 'http://localhost:7000/v1/sessions' \\
  ${bearerHeaders}`}
        />

        <ApiEndpoint
          id="revoke-session"
          method="DELETE"
          path="/v1/sessions/:sessionId"
          title="Revoke one session"
          summary="Revoke the matching session for the signed-in user in this app. A session that is already revoked or is not found for this user and app returns revoked: 0."
          authorization="App credential with sessions:revoke:self and a matching Authorization: Bearer access token."
          request="Path sessionId. No body or query parameters."
          responseStatus={200}
          response={`{
  "message": "The session has been ended.",
  "data": { "revoked": 1 }
}`}
          errors={["401 · The credential, access token, or active session is invalid.", "403 · The credential lacks sessions:revoke:self or the token belongs to another app.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request DELETE 'http://localhost:7000/v1/sessions/replace-with-session-id' \\
  ${bearerHeaders}`}
        />

        <ApiModulePagination
          previous={{ title: "Auth API", href: "/docs/api/auth" }}
          next={{ title: "Identity API", href: "/docs/api/identity" }}
        />
      </div>
    </DocsPage>
  );
}
