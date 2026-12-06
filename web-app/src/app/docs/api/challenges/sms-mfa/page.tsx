import type { Metadata } from "next";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "SMS MFA · API Reference",
  description: "Verify a phone number and use app-delivered SMS codes as an MFA factor.",
};

const userHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Authorization: Bearer your-access-token' --header 'Content-Type: application/json'";
const appHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";

export default function SmsMfaPage() {
  return (
    <DocsPage
      title="SMS MFA"
      description="Verify a phone number, activate SMS as the account’s one MFA method, then send sign-in codes through your own app backend."
    >
      <div className="space-y-5">
        <Callout title="Your app delivers the code">
          <p>The identity service does not connect to an SMS or email provider. The trusted app backend receives the six-digit proof from the API response and sends it through the app’s messaging service. A phone must be verified here before it can be used for MFA.</p>
        </Callout>

        <ApiEndpoint
          id="sms-mfa-enroll"
          method="POST"
          path="/v1/mfa/sms/enroll"
          title="Verify a phone for MFA"
          summary="Send a one-time code to the E.164 phone number in your request."
          authorization="The app credential, a matching user access token, and the current password. First enrollment needs a session created in the last ten minutes. Replacing an active factor also needs an MFA check within the last ten minutes."
          requestExample={`{
  "phoneNumber": "+15550123456",
  "password": "replace-with-current-password"
}`}
          responseStatus={202}
          responseMeaning="Deliver proof to recipientPhone, then post that same enrollmentId and code to the confirmation endpoint using the same access token."
          response={`{
  "message": "Phone code issued. Deliver it to the phone and confirm it to enable SMS MFA.",
  "data": {
    "enrollmentId": "replace-with-enrollment-id",
    "method": "sms",
    "expiresAt": "<ISO date-time>",
    "proof": "123456",
    "recipientPhone": "+15550123456"
  }
}`}
          errors={["400 · The phone number or request body is malformed.", "401 · The session or current password is invalid.", "403 · The session is too old or the active factor was not recently verified.", "409 · This phone is already enrolled by another account in this app.", "503 · Phone challenge storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/mfa/sms/enroll' \\
  ${userHeaders} \\
  --data '{"phoneNumber":"+15550123456","password":"replace-with-current-password"}'`}
        />

        <ApiEndpoint
          id="sms-mfa-confirm"
          method="POST"
          path="/v1/mfa/sms/confirm"
          title="Confirm phone ownership"
          summary="Submit the code delivered to the requested phone. A successful confirmation makes SMS the active MFA method."
          authorization="The same app credential and user session used to issue the enrollment code."
          requestExample={`{
  "enrollmentId": "replace-with-enrollment-id",
  "code": "123456"
}`}
          responseStatus={200}
          responseMeaning="Save the returned recovery codes now. Enabling the factor revokes existing sessions, so the user must sign in again."
          response={`{
  "message": "SMS MFA is enabled. Save these backup codes now; they will not be shown again.",
  "data": {
    "backupCodes": ["<backup-code-1>", "...", "<backup-code-10>"],
    "signInRequired": true
  }
}`}
          errors={["400 · The code is wrong, expired, or used five times.", "401 · The session is no longer active.", "409 · Account credentials changed or the phone is already enrolled.", "429 · The app account reached the shared MFA verification limit. Follow Retry-After.", "503 · Phone verification could not be completed."]}
          curl={`curl --request POST 'http://localhost:7000/v1/mfa/sms/confirm' \\
  ${userHeaders} \\
  --data '{"enrollmentId":"replace-with-enrollment-id","code":"123456"}'`}
        />

        <ApiEndpoint
          id="sms-mfa-issue-signin"
          method="POST"
          path="/v1/auth/mfa/sms/issue"
          title="Issue an SMS sign-in code"
          summary="After the primary sign-in returns MFA_REQUIRED, request a code for the account’s verified phone. Resending replaces the code and keeps the same five-attempt budget."
          authorization="The same app credential used for primary sign-in. No user session is required."
          requestExample={'{ "pendingToken": "replace-with-pending-token" }'}
          responseStatus={202}
          responseMeaning="Send proof to recipientPhone. Use the returned challengeId, proof, and method sms with the pending token at POST /v1/auth/mfa/complete."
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
          errors={["400 · The continuation is invalid, expired, or has exhausted its attempts.", "429 · Too many SMS codes were requested. Follow Retry-After.", "503 · Phone challenge storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/sms/issue' \\
  ${appHeaders} \\
  --data '{"pendingToken":"replace-with-pending-token"}'`}
        />

        <ApiModulePagination
          previous={{ title: "Set up an authenticator", href: "/docs/api/challenges/totp-enrollment" }}
          next={{ title: "Set up passkeys", href: "/docs/api/challenges/passkeys" }}
        />
      </div>
    </DocsPage>
  );
}
