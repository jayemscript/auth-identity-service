import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Sign in with MFA · API Reference",
  description: "Finish a pending sign-in with TOTP, a backup code, verified-phone SMS, or a passkey.",
};

const headers = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";

export default function MfaSignInPage() {
  return (
    <DocsPage
      title="Sign in with MFA"
      description="After primary sign-in succeeds, finish with the account’s active factor or a saved backup code."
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
            "methods": ["totp", "backup-code"]
  }
}`}</CodeBlock>
          <p><code>methods</code> contains the account’s active factor (<code>totp</code>, <code>sms</code>, or <code>passkey</code>) and <code>backup-code</code>. The service creates the session only after MFA succeeds. Keep <code>pendingToken</code> private and use it only in the next request.</p>
        </DocSection>

        <ApiEndpoint
          id="mfa-complete"
          method="POST"
          path="/v1/auth/mfa/complete"
          title="Finish sign-in"
          summary="Submit the pending token and a proof for the enrolled method. TOTP and backup codes are single-use; SMS codes and passkey ceremonies are also consumed once."
          authorization="Use the same active app credential. You do not need a user access token to finish sign-in."
          request="Use method totp with a six-digit string, backup-code with an unused recovery code, sms with the challengeId and six-digit code, or passkey with its ceremonyId and assertion. If the primary request included deviceId, send that same value here."
          requestExample={`{
  "pendingToken": "replace-with-pending-token",
  "method": "totp",
  "code": "123456"
}`}
          responseStatus={201}
          responseMeaning="The service created the session. Save the access token, refresh token, and session ID. Refreshing this session continues the original sign-in."
          response={`{
  "message": "Welcome, Sam! You are signed in.",
  "data": {
    "sessionId": "session-id",
    "accessToken": "<access-token>",
    "refreshToken": "<refresh-token>",
    "accessTokenExpiresAt": "<ISO date-time>",
    "refreshTokenExpiresAt": "<ISO date-time>"
  }
}`}
          errors={["400 · The factor proof or pending sign-in is invalid, expired, exhausted, or already used.", "401 · The pending account is locked or no longer eligible.", "403 · The app or source IP does not have access.", "409 · Account state changed. Start a new sign-in.", "429 · Too many requests. Follow Retry-After.", "503 · Sign-in is temporarily unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/complete' \\
  ${headers} \\
  --data '{"pendingToken":"replace-with-pending-token","method":"totp","code":"123456"}'`}
        />

        <Callout title="Use a backup code when the authenticator is unavailable">
          <p>Send the pending token to the same completion endpoint with <code>method</code> set to <code>backup-code</code>. Each successful use consumes that backup code. You can <Link className="underline underline-offset-4" href="/docs/api/challenges/mfa-management">replace the set from account settings</Link> when needed.</p>
        </Callout>

        <Callout title="SMS and passkey sign-in">
          <p>For SMS, issue a code to the verified phone using <Link className="underline underline-offset-4" href="/docs/api/challenges/sms-mfa">the SMS MFA page</Link>. For a passkey, request assertion options on <Link className="underline underline-offset-4" href="/docs/api/challenges/passkeys">the passkeys page</Link>. Both methods finish through this same endpoint with their method-specific fields.</p>
        </Callout>

        <ApiModulePagination
          previous={{ title: "Set up passkeys", href: "/docs/api/challenges/passkeys" }}
          next={{ title: "Manage MFA and backup codes", href: "/docs/api/challenges/mfa-management" }}
        />
      </div>
    </DocsPage>
  );
}
