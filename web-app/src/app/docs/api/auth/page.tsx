import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocsPage } from "@/components/site/docs-layout";

const appHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";

const defaultLimit = "100 per route and client IP each 60 seconds, plus the 600 per-IP service ceiling.";
const loginLimit = "30 requests per app and client IP each 60 seconds, plus the 600 per-IP service ceiling. A login lockout still returns the generic 401.";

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
        <p className="text-sm leading-7 text-muted-foreground">App endpoints require the registered app slug in <code>X-App-Id</code> and that app's active key in <code>X-API-Key</code>. Keys are not divided into operation scopes. See the <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api">API Reference overview</Link> for the common headers and response format.</p>
        <Callout title="Typical sign-in flow">
          <p>Register or seed an account in this app, verify its sign-in contact, and call login. Email accounts use their email or username. Phone-registration accounts use their verified E.164 login phone or username. Save the access token, refresh token, and session ID after sign-in completes. Each account belongs to one app. Send the access token as a Bearer token to list or revoke sessions. When access expires, send the refresh token to refresh and replace both tokens with the returned pair.</p>
          <p className="mt-2">Sessions use shared defaults: access tokens last 15 minutes, idle sessions expire after 7 days without refresh, and sessions have a 30-day hard limit. A fourth active login removes the session that was refreshed least recently. IP binding is off and refresh-token reuse detection is on.</p>
          <p className="mt-2">Apps may also offer <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/passwordless-login">passwordless sign-in</Link> or use <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/device-verification">new-device verification</Link> for password sign-in.</p>
          <p className="mt-2">The email-based new-device challenge is for email-login accounts. Phone-login accounts use the standard login route and still complete enrolled MFA. The login phone is separate from an SMS MFA phone.</p>
          <p className="mt-2"><Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/auth/sessions">Continue to Auth sessions →</Link></p>
        </Callout>

        <Callout title="If the account has MFA enabled">
          <p>A successful password, passwordless, or device check does not create a session yet. The service returns HTTP <code>202</code> with <code>data.code</code> set to <code>MFA_REQUIRED</code>. Complete the second factor before the service issues session tokens.</p>
          <CodeBlock label="MFA required response · HTTP 202">{`{
  "message": "MFA is required to finish signing in.",
  "data": {
    "code": "MFA_REQUIRED",
    "pendingToken": "replace-with-pending-token",
    "expiresAt": "<ISO date-time>",
    "methods": ["totp", "sms", "passkey", "backup-code"]
  }
}`}</CodeBlock>
          <p className="mt-2">Use <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/mfa-sign-in">MFA sign-in</Link> to choose one of the enrolled methods: TOTP, SMS, passkey, or a backup code. The <code>202 MFA_REQUIRED</code> response lists available methods. If a user loses TOTP and backup codes, the app can offer <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/totp-recovery">self-service TOTP recovery by email</Link>. Related guides: <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/totp-enrollment">set up an authenticator</Link>, <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/sms-mfa">set up SMS MFA</Link>, <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/passkeys">set up passkeys</Link>, <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/mfa-management">manage MFA methods and backup codes</Link>, and <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/trusted-devices">manage trusted devices</Link>.</p>
        </Callout>

        <ApiEndpoint
          id="login"
          method="POST"
          path="/v1/auth/login"
          title="Sign in"
          summary="Authenticate an email account with email or username, or a phone account with its verified E.164 phone number or username, and a password. The optional deviceId is supplied by the consuming app."
          authorization="The active app credential for the app in X-App-Id."
          request="Send the account identifier and exact password. deviceId is optional."
          requestExample={`{
  "identifier": "+6591234567",
  "password": "replace-with-password",
  "deviceId": "device_1234567890abcdef"
}`}
          requestFields={[
            { field: "identifier", example: "+6591234567", description: "For an email account, use its email or username. For a phone-registration account, use its verified E.164 login phone or username. A profile or SMS MFA phone is not a login identifier. The service trims spaces and converts the value to lowercase." },
            { field: "password", example: "replace-with-password", description: "The exact password the user chose. It is checked as supplied and must be at most 128 characters." },
            { field: "deviceId", example: "device_1234567890abcdef", description: "Optional stable identifier from the consuming app. When supplied, it must contain 22–128 letters, digits, underscores, or hyphens." },
          ]}
          responseStatus={201}
          responseMeaning="A sign-in that passes all requirements returns a session and tokens. An email account awaiting verification returns 401 with EMAIL_VERIFICATION_REQUIRED. An MFA-enrolled account whose sign-in contact is verified returns 202 with data.code MFA_REQUIRED and a pending token."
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
          errors={["400 · Required fields or request values are invalid.", "401 · Wrong passwords, unknown accounts, and active login locks use the generic credentials error. A correct password for an email account that still needs verification returns EMAIL_VERIFICATION_REQUIRED and details.userId. Unverified phone accounts do not receive this email verification code.", "403 · The app, account, or source IP is unavailable. If the password matches a deleted account, code ACCOUNT_DELETED includes details.deletedAt; no session is created.", "429 · The per-app and IP login limit or shared service limit was reached. Retry-After gives the wait in seconds.", "503 · Sign-in could not be completed temporarily."]}
          rateLimit={loginLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/login' \\
  ${appHeaders} \\
  --data '{"identifier":"+6591234567","password":"replace-with-password","deviceId":"device_1234567890abcdef"}'`}
        />

        <Callout title="When an email account needs verification">
          <p>If the password is correct and the account is eligible in this app, but its email has not been verified, login returns HTTP <code>401</code> with <code>code: EMAIL_VERIFICATION_REQUIRED</code> and <code>details.userId</code>. The response contains no session or tokens. The ID is for the trusted app backend to start email verification. Keep it and the app credential on the backend.</p>
          <CodeBlock label="Email verification required · HTTP 401">{`{
  "statusCode": 401,
  "message": "Verify your email address before signing in to this app.",
  "error": "Unauthorized",
  "code": "EMAIL_VERIFICATION_REQUIRED",
  "details": {
    "userId": "7c47bd45-7ac4-4674-a667-34d53e72cd4d"
  },
  "timestamp": "2026-12-12T09:00:00.000Z",
  "path": "/v1/auth/login"
}`}</CodeBlock>
          <p className="mt-2">The trusted backend reads <code>details.userId</code>, calls <code>POST /v1/challenges/email-verification</code> with that ID and <code>method: "otp"</code>, then sends the returned proof to the recipient through its own mailer. It calls the challenge verify endpoint with the submitted code, then applies the returned action token through <code>PUT /v1/registration/{"{userId}"}/email-verification</code>. After verification succeeds, ask the user to sign in again. See <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/email-verification">the email verification walkthrough</Link> for request and response examples. Wrong-password responses remain generic and contain no account ID.</p>
          <p className="mt-2">An enrolled MFA account returns HTTP <code>202</code> with <code>MFA_REQUIRED</code> after its sign-in contact passes verification. That response contains a pending token and available factors instead of a completed session.</p>
        </Callout>

        <ApiEndpoint
          id="verify-token"
          method="POST"
          path="/v1/auth/verify"
          title="Verify a token"
          summary="Check the token type and whether its app-bound session is still active. An inactive or app-mismatched token is a successful check and returns active: false with HTTP 200."
          authorization="The active app credential for the app in X-App-Id."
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
          errors={["400 · token or tokenType is missing or invalid.", "401 · The app credential is missing or invalid.", "429 · The shared rate limit was reached.", "503 · The service could not check the session temporarily. A token that is invalid or inactive returns active: false instead of an error."]}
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
          summary="Rotate a valid refresh token and issue a new access and refresh token for the same session. Replace the saved pair with the response. Reusing an older refresh token revokes the session."
          authorization="The active app credential for the app in X-App-Id."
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
          errors={["400 · refreshToken is missing.", "401 · The refresh token is invalid, expired, already used, belongs to another app, or is tied to an unverified account.", "429 · The shared rate limit was reached."]}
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
          authorization="The app credential and a matching Authorization: Bearer access token."
          request="No JSON body. Send Authorization: Bearer <access-token> for the active session you want to end."
          responseStatus={201}
          response={`{
  "message": "You have been signed out.",
  "data": { "revoked": 1 }
}`}
          errors={["401 · The access token or session is invalid, expired, revoked, or the account's sign-in contact is not verified.", "403 · The token belongs to another app or account.", "429 · The shared rate limit was reached."]}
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
