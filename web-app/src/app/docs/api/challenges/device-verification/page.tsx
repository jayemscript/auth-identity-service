import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocsPage, DocSection } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "New-device verification · API Reference",
  description: "Verify an untrusted device after a successful app-local password check.",
};

const headers = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";
const deviceId = "device_12345678901234567890";

export default function DeviceVerificationPage() {
  return (
    <DocsPage
      title="New-device verification challenge"
      description="Require mailbox proof after a correct password when the device has not been verified for the current credential version."
    >
      <div className="space-y-5">
        <Callout title="This check is optional for each app">
          <p>When an app wants this check, it uses this route for its password sign-in flow. The existing <code>/v1/auth/login</code> route remains available to trusted app backends. No session or token is returned before a new device completes the challenge.</p>
          <p className="mt-2">The identity service returns the OTP or token to the trusted caller. The app handles delivery and links. Postman can use the proof directly.</p>
          <p className="mt-2">Run these challenge routes on one service instance and keep start, verify, and complete on it. Action tokens are process-local, even after OTP verification. A restart clears them; token proofs are cleared too, while unexpired OTP proofs remain in PostgreSQL.</p>
        </Callout>

        <DocSection title="What counts as a verified device">
          <p className="text-sm leading-6 text-muted-foreground">An observed device record is not trusted by itself. Without MFA, completing this challenge creates the session and records the device at the current credential version. Email proof confirms mailbox access. It does not count as MFA.</p>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">For an MFA account, the device challenge returns <code>202 MFA_REQUIRED</code>. The service creates neither the session nor the trusted-device record yet. Finish MFA with the same <code>deviceId</code>. Successful MFA completion creates the session and records the device at the current credential version. A password change requires the device to verify again.</p>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">On a later password sign-in through this route, a trusted device skips the mailbox challenge and still receives <code>202 MFA_REQUIRED</code> when MFA is enrolled. Users can <Link className="underline underline-offset-4" href="/docs/api/challenges/trusted-devices">list and forget their trusted devices</Link>.</p>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">The route shares the 30-per-minute app-and-source-IP password limit and the same account failure counter with <code>/v1/auth/login</code>. Challenge issue is also limited to five per app account per minute.</p>
        </DocSection>

        <ApiEndpoint
          id="device-verification-start"
          method="POST"
          path="/v1/auth/device-verification"
          title="1. Sign in or start device verification"
          summary="Check the password and decide whether the device needs mailbox verification."
          authorization="The active app credential for X-App-Id. No Bearer token is required."
          requestExample={`{
  "identifier": "sam@example.com",
  "password": "replace-with-password",
  "deviceId": "${deviceId}",
  "method": "otp"
}`}
          responseStatus={202}
          responseMeaning="A device that needs the mailbox check receives the challenge shown below. On a trusted device, this route returns 201 with a session or 202 with data.code MFA_REQUIRED if the account has MFA."
          response={`{
  "message": "Device verification is required. Complete the challenge before using this device.",
  "data": {
    "challengeId": "otp-challenge-id",
    "method": "otp",
    "expiresAt": "<ISO date-time>",
    "proof": "123456",
    "recipientEmail": "sam@example.com"
  }
}`}
          errors={["400 · The identifier, password, deviceId, or method is malformed.", "401 · Credentials are invalid, the account is locked, or the account is not eligible.", "403 · The source IP is denied by this app's security rules.", "409 · The account changed while the password was checked.", "429 · The shared 30-per-minute password or five-per-minute account limit was reached.", "503 · Sign-in or challenge storage is unavailable."]}
          rateLimit="30 password requests per minute per app and source IP, shared with /v1/auth/login; five challenge issues per minute per app account."
          curl={`curl --request POST 'http://localhost:7000/v1/auth/device-verification' \\
  ${headers} \\
  --data '{"identifier":"sam@example.com","password":"replace-with-password","deviceId":"${deviceId}","method":"otp"}'`}
        />

        <ApiEndpoint
          id="device-verification-verify"
          method="POST"
          path="/v1/auth/device-verification/:challengeId/verify"
          title="2. Verify the proof"
          summary="Submit the OTP or token with the exact deviceId used to start the password sign-in."
          authorization="Use the same active app credential used to start the challenge."
          requestExample={`{
  "proof": "123456",
  "deviceId": "${deviceId}"
}`}
          responseStatus={200}
          responseMeaning="The proof matched and was consumed. No session exists yet. Use the returned action token to complete sign-in with the same deviceId."
          response={`{
  "message": "Challenge proof verified. Use the action token to finish signing in.",
  "data": {
    "actionToken": "<short-lived-action-token>",
    "expiresAt": "<ISO date-time>"
  }
}`}
          errors={["400 · The proof, challenge, or device binding is invalid, expired, exhausted, or already used.", "401 · The app credential is invalid.", "429 · The shared request limit was reached.", "503 · Challenge storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/device-verification/replace-with-challenge-id/verify' \\
  ${headers} \\
  --data '{"proof":"123456","deviceId":"${deviceId}"}'`}
        />

        <ApiEndpoint
          id="device-verification-complete"
          method="POST"
          path="/v1/auth/device-verification/:challengeId/complete"
          title="3. Complete device proof"
          summary="Consume the action token. Without MFA, create a session and trust the device. With MFA, return a continuation and wait to trust the device until MFA succeeds."
          authorization="Use the same active app credential and exact deviceId used to start and verify the challenge."
          requestExample={`{
  "actionToken": "replace-with-action-token",
  "deviceId": "${deviceId}"
}`}
          responseStatus={201}
          responseMeaning="Accounts without MFA receive HTTP 201 and a session. MFA-enrolled accounts receive HTTP 202 with data.code MFA_REQUIRED. The device is trusted only after MFA completion succeeds."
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
          errors={["400 · The action token is invalid, expired, already used, or bound to another device.", "401 · An active account lock or current eligibility rule blocks sign-in.", "409 · The account or credential version changed after proof verification.", "429 · The shared request limit was reached.", "503 · The session could not be created temporarily."]}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/device-verification/replace-with-challenge-id/complete' \\
  ${headers} \\
  --data '{"actionToken":"replace-with-action-token","deviceId":"${deviceId}"}'`}
        />

        <DocSection title="MFA response after device proof">
          <p>When the account has MFA, the third device-verification call returns a pending sign-in instead of session tokens. Complete it at the method route shown in the <Link className="underline underline-offset-4" href="/docs/api/challenges/mfa-sign-in">MFA sign-in guide</Link>, and include the same <code>deviceId</code> used for device verification.</p>
          <CodeBlock label="MFA required after device proof · HTTP 202">{`{
  "message": "MFA is required to finish signing in.",
  "data": {
    "code": "MFA_REQUIRED",
    "pendingToken": "replace-with-pending-token",
    "expiresAt": "<ISO date-time>",
    "methods": ["totp", "sms", "passkey", "backup-code"]
  }
}`}</CodeBlock>
          <p>After MFA succeeds, the service returns the normal session response and stores the trusted-device state. The next password sign-in through <code>/v1/auth/device-verification</code> skips the email challenge but still requires MFA.</p>
        </DocSection>

        <ApiModulePagination
          previous={{ title: "Passwordless sign-in", href: "/docs/api/challenges/passwordless-login" }}
          next={{ title: "Invitation verification", href: "/docs/api/challenges/invitation" }}
        />
      </div>
    </DocsPage>
  );
}
