import type { Metadata } from "next";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Set up an authenticator · API Reference",
  description: "Enroll TOTP for an app account by confirming codes from two authenticator periods.",
};

const headers = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Authorization: Bearer your-access-token' --header 'Content-Type: application/json'";
const authorization = "The app credential and a matching user access token from a session created within the past ten minutes.";

export default function TotpEnrollmentPage() {
  return (
    <DocsPage
      title="Set up an authenticator"
      description="Add time-based one-time codes (TOTP) to an account. Enrollment requires two codes, each from a different 30-second period."
    >
      <div className="space-y-5">
        <Callout title="Try it with Postman and an authenticator app">
          <p>Use an email-verified account. Sign in and use the returned access token for setup and both confirmations. The authenticator app generates the codes. Your app can render the setup URI as a QR code or let the user enter the setup key.</p>
        </Callout>

        <ApiEndpoint
          id="totp-enroll"
          method="POST"
          path="/v1/mfa/totp/enroll"
          title="Start authenticator setup"
          summary="Check the current password and create a pending enrollment for the signed-in account."
          authorization={authorization}
          requestExample={'{ "password": "replace-with-current-password" }'}
          responseStatus={201}
          responseMeaning="Save the enrollment ID and add the returned URI to the authenticator app. Treat the URI as a secret and present it only during setup. If MFA is already active, the old factor stays active until the new enrollment is confirmed."
          response={`{
  "message": "Scan the authenticator setup URI, then confirm two consecutive codes.",
  "data": {
    "enrollmentId": "replace-with-enrollment-id",
    "otpauthUri": "otpauth://totp/example?secret=REPLACEWITHSETUPKEY",
    "expiresAt": "<ISO date-time>"
  }
}`}
          errors={["400 · The request is malformed.", "401 · The session or current password is invalid.", "403 · This session is too old; an active factor also needs a recent MFA check.", "429 · Too many requests. Follow Retry-After.", "503 · TOTP encryption or storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/mfa/totp/enroll' \\
  ${headers} \\
  --data '{"password":"replace-with-current-password"}'`}
        />

        <ApiEndpoint
          id="totp-confirm"
          method="POST"
          path="/v1/mfa/totp/confirm"
          title="Confirm two authenticator codes"
          summary="Send the first six-digit code as a string. After the authenticator rolls over to a new code, repeat the request with the same enrollment ID and access token."
          authorization={authorization}
          requestExample={`{
  "enrollmentId": "replace-with-enrollment-id",
  "code": "123456"
}`}
          responseStatus={202}
          responseMeaning="The first code matched. Wait until nextCodeAt and use a code from a later authenticator period. MFA is still pending."
          response={`{
  "message": "First code confirmed. Wait for the next authenticator code and submit it to finish enrollment.",
  "data": { "nextCodeAt": "<ISO date-time>" }
}`}
          errors={["400 · The code is wrong, the enrollment expired, or its five attempts were used.", "401 · The user session is invalid.", "409 · Wait for a different code from a later 30-second time step, or restart after account credentials change.", "429 · The app account reached the shared MFA verification limit. Follow Retry-After.", "503 · Verification or encrypted-secret storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/mfa/totp/confirm' \\
  ${headers} \\
  --data '{"enrollmentId":"replace-with-enrollment-id","code":"123456"}'`}
        />

        <Callout title="Second code accepted · HTTP 200">
          <p>On the first MFA enrollment, save all ten backup codes somewhere safe because this is their only display. Adding TOTP to an account with another factor returns an empty backupCodes array and preserves the existing codes. Enrollment signs out the account’s existing sessions.</p>
          <CodeBlock label="Completed enrollment">{`{
  "message": "MFA is enabled. Save these backup codes now; they will not be shown again.",
  "data": {
    "backupCodes": [
      "<backup-code-1>", "<backup-code-2>", "<backup-code-3>",
      "<backup-code-4>", "<backup-code-5>", "<backup-code-6>",
      "<backup-code-7>", "<backup-code-8>", "<backup-code-9>",
      "<backup-code-10>"
    ],
    "signInRequired": true
  }
}`}</CodeBlock>
        </Callout>

        <ApiModulePagination
          previous={{ title: "New-device verification", href: "/docs/api/challenges/device-verification" }}
          next={{ title: "Recover a lost authenticator", href: "/docs/api/challenges/totp-recovery" }}
        />
      </div>
    </DocsPage>
  );
}
