import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

const appHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";

const defaultLimit = "100 per route and client IP each 60 seconds, plus the 600 per-IP service ceiling.";

export const metadata: Metadata = {
  title: "Auth API",
  description: "Direct request and response examples for sign-in, tokens, logout, and JWKS.",
};

export default function AuthApiPage() {
  return (
    <DocsPage
      description="Use Auth to sign in, check a token, rotate a refresh token, and end the current session. Every request can be tested directly with cURL or Postman."
      title="Auth API"
    >
      <div className="space-y-6">
        <p className="text-sm leading-7 text-muted-foreground">App endpoints require the registered app slug in <code>X-App-Id</code> and an app credential in <code>X-API-Key</code>. Credentials need the scope listed for each operation. The shared <code>API_KEY</code> fallback is also accepted on <code>/v1</code> routes. See the <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api">API Reference overview</Link> for the common headers and response format.</p>
        <Callout title="Typical sign-in flow">
          <p>Register or seed a user in this app, call login, and save the returned access token, refresh token, and session ID. Send the access token as a Bearer token to list or revoke sessions. When access expires, send the refresh token to refresh and replace both tokens with the returned pair.</p>
          <p className="mt-2"><Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/auth/sessions">Continue to Auth sessions →</Link></p>
        </Callout>

        <ApiEndpoint
          id="login"
          method="POST"
          path="/v1/auth/login"
          title="Sign in"
          summary="Authenticate with an email address or username and password. The optional deviceId is a 22–128 character base64url identifier supplied by the consuming app."
          authorization="App credential with auth:login, or the shared API_KEY fallback."
          request="Send the account identifier and exact password. deviceId is optional."
          requestExample={`{
  "identifier": "sam@example.com",
  "password": "replace-with-password",
  "deviceId": "device_1234567890abcdef"
}`}
          requestFields={[
            { field: "identifier", example: "sam@example.com", description: "The user's email address or username. The service trims spaces and converts it to lowercase before looking up the account." },
            { field: "password", example: "replace-with-password", description: "The exact password the user chose. It is checked as supplied and must be at most 128 characters." },
            { field: "deviceId", example: "device_1234567890abcdef", description: "Optional stable identifier from the consuming app. When supplied, it must contain 22–128 letters, digits, underscores, or hyphens." },
          ]}
          responseStatus={201}
          response={`{
  "message": "Welcome, sam! You are signed in.",
  "data": {
    "sessionId": "session-id",
    "accessToken": "<access-token>",
    "refreshToken": "<refresh-token>",
    "accessTokenExpiresAt": "<ISO date-time>",
    "refreshTokenExpiresAt": "<ISO date-time>"
  }
}`}
          errors={["400 · Required fields or request values are invalid.", "401 · App, account, or password is invalid, or this app requires email verification.", "403 · The credential lacks auth:login or the app blocks sign-in.", "409 · SESSION_LIMIT_REACHED when the app's session limit blocks a new session.", "429 · The shared rate limit was reached.", "503 · Sign-in could not be completed temporarily."]}
          rateLimit={defaultLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/login' \\
  ${appHeaders} \\
  --data '{"identifier":"sam@example.com","password":"replace-with-password","deviceId":"device_1234567890abcdef"}'`}
        />

        <ApiEndpoint
          id="verify-token"
          method="POST"
          path="/v1/auth/verify"
          title="Verify a token"
          summary="Check the token type and whether its app-bound session is still active. An inactive or app-mismatched token is a successful check and returns active: false with HTTP 200."
          authorization="App credential with tokens:verify, or the shared API_KEY fallback."
          request="The token must be issued for the app in X-App-Id. Choose the tokenType that matches the value you are checking."
          requestExample={`{
  "token": "replace-with-access-token",
  "tokenType": "access"
}`}
          requestFields={[
            { field: "token", example: "replace-with-access-token", description: "The signed access or refresh token to check. Replace this sample with the full token string." },
            { field: "tokenType", example: "access", description: "Use access for an access token or refresh for a refresh token. It must match the token's actual type." },
          ]}
          responseStatus={200}
          response={`{
  "message": "This token is active.",
  "data": {
    "active": true,
    "userId": "user-id",
    "appId": "your-app-slug",
    "sessionId": "session-id",
    "expiresAt": "<ISO date-time>"
  }
}`}
          errors={["400 · token or tokenType is missing or invalid.", "403 · The credential lacks tokens:verify.", "429 · The shared rate limit was reached.", "503 · The service could not check the session temporarily. A token that is invalid or inactive returns active: false instead of an error."]}
          rateLimit={defaultLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/verify' \\
  ${appHeaders} \\
  --data '{"token":"replace-with-access-token","tokenType":"access"}'`}
        />

        <ApiEndpoint
          id="refresh-token"
          method="POST"
          path="/v1/auth/refresh"
          title="Refresh a session"
          summary="Rotate a valid refresh token and issue a new access and refresh token for the same session. Replace the saved pair with the response. Reusing an older refresh token can end the session when reuse detection is enabled."
          authorization="App credential with tokens:refresh, or the shared API_KEY fallback."
          request="Use the latest refresh token returned by login or the previous refresh."
          requestExample={`{
  "refreshToken": "replace-with-refresh-token"
}`}
          requestFields={[
            { field: "refreshToken", example: "replace-with-refresh-token", description: "The signed refresh token for this app's active session. Replace the sample with the full token string." },
          ]}
          responseStatus={201}
          response={`{
  "message": "Your session has been refreshed.",
  "data": {
    "sessionId": "session-id",
    "accessToken": "<new-access-token>",
    "refreshToken": "<new-refresh-token>",
    "accessTokenExpiresAt": "<ISO date-time>",
    "refreshTokenExpiresAt": "<ISO date-time>"
  }
}`}
          errors={["400 · refreshToken is missing.", "401 · The refresh token is invalid, expired, already used, or belongs to another app.", "403 · The credential lacks tokens:refresh.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/refresh' \\
  ${appHeaders} \\
  --data '{"refreshToken":"replace-with-refresh-token"}'`}
        />

        <ApiEndpoint
          id="logout"
          method="POST"
          path="/v1/auth/logout"
          title="Sign out the current session"
          summary="Revoke the active session identified by the access token. After logout, that token cannot access protected session routes."
          authorization="App credential with sessions:revoke:self and a matching Authorization: Bearer access token."
          request="No JSON body. Send Authorization: Bearer <access-token> for the active session you want to end."
          responseStatus={201}
          response={`{
  "message": "You have been signed out.",
  "data": { "revoked": 1 }
}`}
          errors={["401 · The access token or session is invalid, expired, revoked, or lacks required email proof.", "403 · The credential lacks sessions:revoke:self or the token belongs to another app.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/logout' \\
  ${appHeaders} \\
  --header 'Authorization: Bearer replace-with-access-token'`}
        />

        <ApiEndpoint
          id="jwks"
          method="GET"
          path="/.well-known/jwks.json"
          title="Get public signing keys"
          summary="Retrieve public JSON Web Keys for verifying signed access tokens. The response is a raw JWKS object, not the standard message/data envelope."
          authorization="Public. No app or user token is required."
          request="No JSON body or query parameters. This public endpoint returns the service's current public signing keys."
          responseStatus={200}
          response={`{
  "keys": [
    {
      "kty": "EC",
      "crv": "P-256",
      "x": "<public-x-coordinate>",
      "y": "<public-y-coordinate>",
      "kid": "key-id",
      "alg": "ES256"
    }
  ]
}`}
          errors={["429 · The shared rate limit was reached.", "500 · The key set could not be read."]}
          rateLimit="100 per route and client IP each 60 seconds, plus the 600 per-IP service ceiling."
          curl="curl --request GET 'http://localhost:7000/.well-known/jwks.json'"
        />

        <ApiModulePagination
          previous={{ title: "API Reference overview", href: "/docs/api" }}
          next={{ title: "Auth sessions", href: "/docs/api/auth/sessions" }}
        />
      </div>
    </DocsPage>
  );
}
