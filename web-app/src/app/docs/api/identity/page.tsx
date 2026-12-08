import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

const appHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";
const defaultLimit = "100 per route and client IP each 60 seconds, plus the 600 per-IP service ceiling.";
const registrationFields = [
  { field: "name", example: "Sam Example", description: "Required display name. The service trims leading and trailing spaces. It can contain up to 120 characters." },
  { field: "email", example: "sam@example.com", description: "Required for email registration through this endpoint. For phone-only signup, use the phone registration endpoints below; email can be collected separately by the app." },
  { field: "password", example: "replace-with-password", description: "Required password with 8–128 characters. It is passed as supplied, so keep the exact value the user chose." },
  { field: "username", example: "sam_example", description: "Optional sign-in name. The service trims it, converts it to lowercase, and accepts 3–32 letters, digits, dots, underscores, or hyphens." },
  { field: "phone", example: "+1-555-0100", description: "Optional profile phone for an email-login account. It is not a sign-in phone or an enrolled MFA phone." },
];

export const metadata: Metadata = {
  title: "Identity API",
  description: "Register app-owned accounts with email or phone verification and check account access.",
};

export default function IdentityApiPage() {
  return (
    <DocsPage
      description="Identity routes create accounts owned by the app named in X-App-Id. Test each request directly with cURL or Postman."
      title="Identity API"
    >
      <div className="space-y-6">
        <p className="text-sm leading-7 text-muted-foreground">All operations use <code>X-App-Id</code> and that app's active <code>X-API-Key</code>. Each account belongs to exactly one app. A person who uses multiple apps has a separate account, password, contact verification state, and sessions in each one.</p>
        <Callout title="How registration values are normalized">
          <p>The service trims the name and phone, trims and lowercases email and username. Passwords are passed as supplied and are not lowercased or trimmed. Email and username must be unique inside one app; another app can have the same values.</p>
        </Callout>
        <Callout title="Choose email or phone registration">
          <p><code>POST /v1/registration</code> creates an email-login account that must complete the <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges/email-verification">email-verification challenge</Link>. For a phone-only account, request an SMS code and create the account only after the code is verified with the two phone endpoints below. The identity service returns the code to the trusted app backend; the app sends it through its own SMS provider.</p>
          <p className="mt-2">Phone signup does not need an email. An app may collect email in its own profile flow. This phone registration API does not attach that email to the identity account. The login phone is stored separately from profile and MFA phone fields, so changing SMS MFA does not change the phone used to sign in.</p>
          <p className="mt-2">The same email or username can be registered in another app as a different account with its own password. The app-access check confirms whether the selected app owns the supplied user ID.</p>
          <p className="mt-2"><Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/identity/app-access">Continue to the app-access check →</Link></p>
        </Callout>

        <ApiEndpoint
          id="registration"
          method="POST"
          path="/v1/registration"
          title="Register an account"
          summary="Create an email-login account owned by the app in X-App-Id. The account must complete email verification before sign-in."
          authorization="The active app credential for the app in X-App-Id."
          request="JSON body. Email ownership is confirmed through the email-verification challenge after registration; inline verifiedEmail is not accepted."
          requestExample={`{
  "name": "Sam Example",
  "email": "sam@example.com",
  "password": "replace-with-password",
  "username": "sam_example",
  "phone": "+1-555-0100"
}`}
          requestFields={registrationFields}
          responseStatus={201}
          response={`{
  "message": "Your account was created.",
  "data": { "userId": "user-id" }
}`}
          errors={["400 · A required field, email, username, or password is invalid, or inline verifiedEmail was supplied.", "401 · The app credential is missing or invalid.", "403 · The app is unavailable.", "409 · The email or username already exists in this app.", "422 · The account could not be created.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/registration' \\
  ${appHeaders} \\
  --data '{"name":"Sam Example","email":"sam@example.com","password":"replace-with-password","username":"sam_example","phone":"+1-555-0100"}'`}
        />

        <ApiEndpoint
          id="phone-registration-issue"
          method="POST"
          path="/v1/registration/phone/issue"
          title="Request a phone signup code"
          summary="Issue a short-lived SMS code before creating a phone-login account. The trusted app backend receives the code and sends it with its SMS provider."
          authorization="The active app credential for the app in X-App-Id. No user session is needed."
          request="Send a phone number in E.164 format, such as +6591234567. Resending replaces the previous code for this app and phone number."
          requestExample={`{
  "phoneNumber": "+6591234567"
}`}
          requestFields={[
            { field: "phoneNumber", example: "+6591234567", description: "Required international E.164 phone number. Use a leading + and country code, with no spaces or punctuation." },
          ]}
          responseStatus={202}
          response={`{
  "message": "Phone registration code issued. Deliver it to the recipient phone, then complete registration.",
  "data": {
    "challengeId": "otp_12345678-1234-1234-1234-123456789012",
    "expiresAt": "<ISO date-time>",
    "proof": "123456",
    "recipientPhone": "+6591234567"
  }
}`}
          errors={["400 · The phone number is not valid E.164.", "401 · The app credential is missing or invalid.", "403 · The app or source IP is unavailable for registration.", "429 · The per-phone, per-IP, or shared limit was reached. Retry-After gives the wait in seconds.", "503 · Challenge storage or configuration is unavailable."]}
          rateLimit="5 issues per app and phone per 60 seconds, and 30 issues per app and client IP per 60 seconds, plus the shared service limits."
          curl={`curl --request POST 'http://localhost:7000/v1/registration/phone/issue' \\
  ${appHeaders} \\
  --data '{"phoneNumber":"+6591234567"}'`}
        />

        <ApiEndpoint
          id="phone-registration-complete"
          method="POST"
          path="/v1/registration/phone/complete"
          title="Verify the code and create a phone account"
          summary="Verify the signup code and create the app-local account in one database transaction. An unused or invalid code cannot create an account."
          authorization="Use the same active app credential that requested the code. No user session is needed."
          request="Send the challengeId from issue and put the SMS code from the issue response in code. In Postman, copy data.proof into code."
          requestExample={`{
  "challengeId": "{{challengeId}}",
  "code": "{{proof}}",
  "name": "Sam Example",
  "password": "replace-with-password",
  "username": "sam_example"
}`}
          requestFields={[
            { field: "challengeId", example: "{{challengeId}}", description: "The current challenge ID returned by phone/issue. A resend invalidates the prior ID and code." },
            { field: "code", example: "{{proof}}", description: "The six-digit SMS code. It expires after five minutes and allows at most five attempts." },
            { field: "name", example: "Sam Example", description: "Required display name, 1–120 characters." },
            { field: "password", example: "replace-with-password", description: "Required password, 8–128 characters." },
            { field: "username", example: "sam_example", description: "Optional app-local username, 3–32 letters, digits, dots, underscores, or hyphens." },
          ]}
          responseStatus={201}
          response={`{
  "message": "Your phone account was created.",
  "data": { "userId": "user-id" }
}`}
          errors={["400 · The code is invalid, expired, exhausted, or already used.", "401 · The app credential is missing or invalid.", "403 · The app or source IP is unavailable for registration.", "409 · The verified phone number or username already exists in this app. The same phone can be used in another app.", "429 · The shared registration limit was reached.", "503 · Account creation could not be completed. Request a new code and retry."]}
          rateLimit={defaultLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/registration/phone/complete' \\
  ${appHeaders} \\
  --data '{"challengeId":"replace-with-challenge-id","code":"123456","name":"Sam Example","password":"replace-with-password","username":"sam_example"}'`}
        />

        <Callout title="Test phone signup in Postman">
          <p>Call issue from the trusted app backend. Keep <code>data.proof</code> there for SMS delivery and pass <code>data.challengeId</code> to the mobile app. The app submits the challenge ID and the code the user enters to the backend for complete. In Postman, copy <code>data.challengeId</code> and <code>data.proof</code> into the complete request, then sign in using the phone number and password. Both calls use the same app key. A phone signup account is created with a verified login phone; it does not need an email.</p>
        </Callout>

        <ApiEndpoint
          id="email-verification"
          method="PUT"
          path="/v1/registration/:userId/email-verification"
          title="Apply email verification"
          summary="Apply the single-use action token returned by the email-verification challenge flow. The path userId must match the account bound to the challenge."
          authorization="The active app credential for the app in X-App-Id."
          request="After issuing and verifying an email-verification challenge, send its challengeId and actionToken."
          requestExample={`{
  "challengeId": "{{challengeId}}",
  "actionToken": "{{actionToken}}"
}`}
          requestFields={[
            { field: "challengeId", example: "{{challengeId}}", description: "The challenge that issued this one-time action token." },
            { field: "actionToken", example: "{{actionToken}}", description: "The short-lived action token returned after successful proof verification." },
          ]}
          responseStatus={200}
          response={`{
  "message": "The email address was verified for this app.",
  "data": {
    "userId": "user-id",
    "appId": "application-id",
    "verifiedAt": "<ISO date-time>"
  }
}`}
          errors={["400 · The action token is invalid, expired, already used, or belongs to another app account.", "401 · The app credential is missing or invalid.", "403 · The app is unavailable.", "409 · The account is no longer active.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request PUT 'http://localhost:7000/v1/registration/replace-with-user-id/email-verification' \\
  ${appHeaders} \\
  --data '{"challengeId":"replace-with-challenge-id","actionToken":"replace-with-action-token"}'`}
        />

        <ApiModulePagination
          previous={{ title: "Auth sessions", href: "/docs/api/auth/sessions" }}
          next={{ title: "App access check", href: "/docs/api/identity/app-access" }}
        />
      </div>
    </DocsPage>
  );
}
