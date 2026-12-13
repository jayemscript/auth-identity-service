import type { Metadata } from "next";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "SMS MFA · API Reference",
  description: "Verify a phone number and use app-delivered SMS codes as an MFA factor.",
};

const userHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Authorization: Bearer your-access-token' --header 'Content-Type: application/json'";
const appHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";
const sessionResponse = `{
  "message": "Welcome, Sam! You are signed in.",
  "data": {
    "sessionId": "session-id",
    "accessToken": "<access-token>",
    "refreshToken": "<refresh-token>",
    "accessTokenExpiresAt": "<ISO date-time>",
    "refreshTokenExpiresAt": "<ISO date-time>"
  }
}`;

export default function SmsMfaPage() {
  return (
    <DocsPage
      title="SMS MFA"
      description="Verify a phone number, add SMS as an MFA method, then send sign-in codes through your own app backend."
    >
      <div className="space-y-5">
        <Callout title="Your app delivers the code">
          <p>The identity service does not connect to an SMS or email provider. The trusted app backend receives the six-digit proof from the API response and sends it through the app’s messaging service. A phone must be verified here before it can be used for MFA. This MFA phone is separate from a phone-registration account’s login phone; changing one does not change the other.</p>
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
          summary="Submit the code delivered to the requested phone. A successful confirmation adds SMS alongside any other enrolled MFA methods."
          authorization="The same app credential and user session used to issue the enrollment code."
          requestExample={`{
  "enrollmentId": "replace-with-enrollment-id",
  "code": "123456"
}`}
          responseStatus={200}
          responseMeaning="On the first MFA enrollment, save the returned recovery codes. When adding SMS to an account that already has an MFA method, backupCodes is empty and the existing codes stay valid. Factor changes revoke sessions, so sign in again."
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
          responseMeaning="Send proof to recipientPhone. Copy challengeId and put the returned proof in code in the SMS completion request below."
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

        <ApiEndpoint
          id="sms-mfa-complete-signin"
          method="POST"
          path="/v1/auth/mfa/complete/sms"
          title="Complete sign-in with the SMS code"
          summary="Submit the challenge ID and proof returned by the SMS issue request. The URL selects SMS, so do not include a method field."
          authorization="Use the same active app credential as primary sign-in. No user access token is needed. If primary sign-in included deviceId, send that same value here."
          requestExample={`{
  "pendingToken": "replace-with-pending-token",
  "challengeId": "replace-with-challenge-id",
  "code": "123456"
}`}
          responseStatus={201}
          responseMeaning="A valid SMS code is consumed once. The service then creates a session and returns its token pair."
          response={sessionResponse}
          errors={["400 · The code, challenge, or pending sign-in is invalid, expired, exhausted, or already used.", "401 · The pending account is locked or no longer eligible.", "403 · The app or source IP does not have access.", "409 · Account state changed. Start a new sign-in.", "429 · Too many MFA attempts. Follow Retry-After.", "503 · Sign-in is temporarily unavailable."]}
          rateLimit="Five MFA verification attempts per app account each minute. Follow Retry-After when limited."
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/complete/sms' \\
  ${appHeaders} \\
  --data '{"pendingToken":"replace-with-pending-token","challengeId":"replace-with-challenge-id","code":"123456"}'`}
        />

        <ApiModulePagination
          previous={{ title: "Recover a lost authenticator", href: "/docs/api/challenges/totp-recovery" }}
          next={{ title: "Set up passkeys", href: "/docs/api/challenges/passkeys" }}
        />
      </div>
    </DocsPage>
  );
}
