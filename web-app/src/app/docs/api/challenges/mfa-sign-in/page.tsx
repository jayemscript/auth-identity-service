import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Sign in with MFA · API Reference",
  description: "Finish a pending sign-in with TOTP, a backup code, verified-phone SMS, or a passkey.",
};

const headers = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";
const deviceId = "device_12345678901234567890";
const completionAuthorization = "Use the same active app credential as primary sign-in. No user access token is needed. If primary sign-in included deviceId, send that same value here.";
const completionRateLimit = "Five MFA verification attempts per app account each minute. Follow Retry-After when limited.";
const completionErrors = [
  "400 · MFA_INVALID_PROOF means the code was incorrect or expired. Reuse the same pendingToken while attempts remain. The response includes attemptsRemaining and canRetry.",
  "400 · MFA_ATTEMPTS_EXHAUSTED means five attempts were used. Start sign-in again with your primary credential.",
  "400 · An invalid, expired, or already used pending sign-in requires a new sign-in.",
  "401 · The pending account is locked or no longer eligible.",
  "403 · The app or source IP does not have access.",
  "409 · Account state changed. Start a new sign-in.",
  "429 · Too many verification attempts. Follow Retry-After.",
  "503 · Sign-in is temporarily unavailable because of a service or storage failure. Retry only after checking service availability.",
];
const completionResponse = `{
  "message": "Welcome, Sam! You are signed in.",
  "data": {
    "sessionId": "session-id",
    "accessToken": "<access-token>",
    "refreshToken": "<refresh-token>",
    "accessTokenExpiresAt": "<ISO date-time>",
    "refreshTokenExpiresAt": "<ISO date-time>"
  }
}`;

export default function MfaSignInPage() {
  return (
    <DocsPage
      title="Sign in with MFA"
      description="After primary sign-in succeeds, choose any enrolled MFA method or a saved backup code."
    >
      <div className="space-y-5">
        <DocSection title="Start sign-in">
          <p>Use <Link className="underline underline-offset-4" href="/docs/api/auth#login">password sign-in</Link>, <Link className="underline underline-offset-4" href="/docs/api/challenges/passwordless-login">passwordless sign-in</Link>, or <Link className="underline underline-offset-4" href="/docs/api/challenges/device-verification">new-device verification</Link>. After all primary checks succeed for an enrolled account, the response is HTTP <code>202</code> with <code>data.code</code> set to <code>MFA_REQUIRED</code>. If the device route asks for an email proof first, finish that challenge before starting this step.</p>
          <CodeBlock label="MFA required · HTTP 202">{`{
  "message": "MFA is required to finish signing in.",
  "data": {
    "code": "MFA_REQUIRED",
    "pendingToken": "replace-with-pending-token",
    "expiresAt": "<ISO date-time>",
    "methods": ["totp", "sms", "passkey", "backup-code"]
  }
}`}</CodeBlock>
          <p><code>methods</code> lists every enrolled factor (<code>totp</code>, <code>sms</code>, and/or <code>passkey</code>) and includes <code>backup-code</code> while an unused code remains. Choose one method for this sign-in. The same pending token can be used with another listed method if needed. The service creates the session only after proof succeeds.</p>
          <p>The URL selects the factor. The former shared <code>POST /v1/auth/mfa/complete</code> route has been removed, and completion requests do not include a <code>method</code> field.</p>
        </DocSection>

        <Callout title="Finish device verification on the same device">
          <p>If primary sign-in included a <code>deviceId</code>, include that exact value in the MFA completion request. This is required for a continuation from email device verification. The service saves trust for the verified device only after MFA succeeds. On the next password sign-in through <code>/v1/auth/device-verification</code>, the device skips email proof and still completes MFA.</p>
        </Callout>

        <ApiEndpoint
          id="mfa-complete-totp"
          method="POST"
          path="/v1/auth/mfa/complete/totp"
          title="Complete sign-in with 2FA authenticator code (TOTP)"
          summary="Use this when the active MFA method is an authenticator app. Submit its current six-digit code."
          authorization={completionAuthorization}
          requestExample={`{
  "pendingToken": "replace-with-pending-token",
  "code": "123456",
  "deviceId": "${deviceId}"
}`}
          responseStatus={201}
          responseMeaning="The code is accepted once and the service creates a session. Save the returned session ID and token pair."
          response={completionResponse}
          errors={completionErrors}
          rateLimit={completionRateLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/complete/totp' \\
  ${headers} \\
  --data '{"pendingToken":"replace-with-pending-token","code":"123456","deviceId":"${deviceId}"}'`}
        />

        <ApiEndpoint
          id="mfa-sms-issue"
          method="POST"
          path="/v1/auth/mfa/sms/issue"
          title="Issue an SMS sign-in code"
          summary="Request a short-lived code for the verified phone after primary sign-in returns MFA_REQUIRED."
          authorization="Use the same active app credential. No user access token is needed."
          requestExample={'{ "pendingToken": "replace-with-pending-token" }'}
          responseStatus={202}
          responseMeaning="Deliver data.proof to data.recipientPhone through your app’s SMS provider. Copy challengeId and proof into the SMS completion request below."
          response={`{
  "message": "Phone code issued. Deliver it to the verified phone, then complete MFA.",
  "data": {
    "challengeId": "replace-with-challenge-id",
    "method": "sms",
    "expiresAt": "<ISO date-time>",
    "proof": "123456",
    "recipientPhone": "+15550123456"
  }
}`}
          errors={["400 · The pending sign-in is invalid, expired, exhausted, or has no verified phone factor.", "429 · Too many SMS codes were requested. Follow Retry-After.", "503 · Phone challenge storage is unavailable."]}
          rateLimit="Five SMS code requests per app account each minute. Follow Retry-After when limited."
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/sms/issue' \\
  ${headers} \\
  --data '{"pendingToken":"replace-with-pending-token"}'`}
        />

        <ApiEndpoint
          id="mfa-complete-sms"
          method="POST"
          path="/v1/auth/mfa/complete/sms"
          title="Complete sign-in with an SMS code"
          summary="Submit the challenge ID and code from the SMS issue response. The issue response’s proof value goes in code."
          authorization={completionAuthorization}
          requestExample={`{
  "pendingToken": "replace-with-pending-token",
  "challengeId": "replace-with-challenge-id",
  "code": "replace-with-proof",
  "deviceId": "${deviceId}"
}`}
          responseStatus={201}
          responseMeaning="A valid code is consumed once. The service then creates a session and returns its token pair."
          response={completionResponse}
          errors={completionErrors}
          rateLimit={completionRateLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/complete/sms' \\
  ${headers} \\
  --data '{"pendingToken":"replace-with-pending-token","challengeId":"replace-with-challenge-id","code":"replace-with-proof","deviceId":"${deviceId}"}'`}
        />

        <ApiEndpoint
          id="mfa-complete-backup-code"
          method="POST"
          path="/v1/auth/mfa/complete/backup-code"
          title="Complete sign-in with a backup code"
          summary="Use an unused backup code if the authenticator or verified phone is unavailable. Each code works once."
          authorization={completionAuthorization}
          requestExample={`{
  "pendingToken": "replace-with-pending-token",
  "code": "replace-with-unused-backup-code",
  "deviceId": "${deviceId}"
}`}
          responseStatus={201}
          responseMeaning="A valid backup code is consumed once. The service then creates a session and returns its token pair."
          response={completionResponse}
          errors={completionErrors}
          rateLimit={completionRateLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/complete/backup-code' \\
  ${headers} \\
  --data '{"pendingToken":"replace-with-pending-token","code":"replace-with-unused-backup-code","deviceId":"${deviceId}"}'`}
        />

        <ApiEndpoint
          id="mfa-passkey-options"
          method="POST"
          path="/v1/auth/mfa/passkey/options"
          title="Request passkey sign-in options"
          summary="Start a browser WebAuthn assertion for the pending MFA sign-in."
          authorization="Use the same active app credential. No user access token is needed."
          requestExample={'{ "pendingToken": "replace-with-pending-token" }'}
          responseStatus={200}
          responseMeaning="Pass data.options to the browser’s WebAuthn authentication API, then send the returned assertion and ceremonyId to the completion endpoint."
          response={`{
  "message": "Use these WebAuthn request options, then submit the assertion to the MFA completion route.",
  "data": {
    "ceremonyId": "replace-with-ceremony-id",
    "expiresAt": "<ISO date-time>",
    "options": { "challenge": "<challenge>", "rpId": "merchant.example.test", "allowCredentials": [] }
  }
}`}
          errors={["400 · The pending sign-in is invalid or has no active passkey factor.", "503 · Passkey configuration or storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/passkey/options' \\
  ${headers} \\
  --data '{"pendingToken":"replace-with-pending-token"}'`}
        />

        <ApiEndpoint
          id="mfa-complete-passkey"
          method="POST"
          path="/v1/auth/mfa/complete/passkey"
          title="Complete sign-in with a passkey"
          summary="Submit the assertion generated by the browser for the ceremony started above."
          authorization={completionAuthorization}
          request="Replace each assertion placeholder with the actual response from the browser’s WebAuthn authentication API. A placeholder assertion cannot succeed."
          requestExample={`{
  "pendingToken": "replace-with-pending-token",
  "ceremonyId": "replace-with-ceremony-id",
  "deviceId": "${deviceId}",
  "assertion": {
    "id": "<browser-generated credential ID>",
    "rawId": "<browser-generated credential ID>",
    "type": "public-key",
    "response": {
      "authenticatorData": "<browser-generated value>",
      "clientDataJSON": "<browser-generated value>",
      "signature": "<browser-generated value>"
    }
  }
}`}
          responseStatus={201}
          responseMeaning="A verified assertion is consumed once. The service then creates a session and returns its token pair."
          response={completionResponse}
          errors={completionErrors}
          rateLimit={completionRateLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/complete/passkey' \\
  ${headers} \\
  --data '{"pendingToken":"replace-with-pending-token","ceremonyId":"replace-with-ceremony-id","deviceId":"${deviceId}","assertion":{"id":"<browser-generated credential ID>","rawId":"<browser-generated credential ID>","type":"public-key","response":{"authenticatorData":"<browser-generated value>","clientDataJSON":"<browser-generated value>","signature":"<browser-generated value>"}}}'`}
        />

        <DocSection title="Passkey testing note">
          <p>A successful passkey assertion needs a browser or virtual authenticator; Postman can send the request but cannot create the assertion. See the <Link className="underline underline-offset-4" href="/docs/api/challenges/passkeys">Passkeys guide</Link> for registration, browser options, and ceremony details. You can <Link className="underline underline-offset-4" href="/docs/api/challenges/mfa-management">regenerate backup codes</Link> from account settings. If the user lost TOTP and all backup codes, see <Link className="underline underline-offset-4" href="/docs/api/challenges/totp-recovery">self-service TOTP recovery by email</Link>.</p>
        </DocSection>

        <ApiModulePagination
          previous={{ title: "Set up passkeys", href: "/docs/api/challenges/passkeys" }}
          next={{ title: "Manage MFA and backup codes", href: "/docs/api/challenges/mfa-management" }}
        />
      </div>
    </DocsPage>
  );
}
