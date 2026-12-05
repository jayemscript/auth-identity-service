import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

const appHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";
const defaultLimit = "100 per route and client IP each 60 seconds, plus the 600 per-IP service ceiling.";
const registrationFields = [
  { field: "name", example: "Sam Example", description: "Required display name. The service trims leading and trailing spaces. It can contain up to 120 characters." },
  { field: "email", example: "sam@example.com", description: "Required account email. The service trims it and converts it to lowercase before storing it." },
  { field: "password", example: "replace-with-password", description: "Required password with 8–128 characters. It is passed as supplied, so keep the exact value the user chose." },
  { field: "username", example: "sam_example", description: "Optional sign-in name. The service trims it, converts it to lowercase, and accepts 3–32 letters, digits, dots, underscores, or hyphens." },
  { field: "phone", example: "+1-555-0100", description: "Optional phone number. The service trims it and accepts up to 32 characters." },
];

export const metadata: Metadata = {
  title: "Identity API",
  description: "Register app-owned accounts, verify email, and check account access.",
};

export default function IdentityApiPage() {
  return (
    <DocsPage
      description="Identity routes create accounts owned by the app named in X-App-Id. Test each request directly with cURL or Postman."
      title="Identity API"
    >
      <div className="space-y-6">
        <p className="text-sm leading-7 text-muted-foreground">All operations use <code>X-App-Id</code> and that app's active <code>X-API-Key</code>. Each account belongs to exactly one app. A person who uses multiple apps has a separate account, password, email verification state, and sessions in each one.</p>
        <Callout title="How registration values are normalized">
          <p>The service trims the name and phone, trims and lowercases email and username. Passwords are passed as supplied and are not lowercased or trimmed. Email and username must be unique inside one app; another app can have the same values.</p>
        </Callout>
        <Callout title="Registration and sign-in flow">
          <p>Registration creates an account directly under the app in <code>X-App-Id</code>. Email verification is required before that account can sign in. After registration, follow the <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/challenges">email-verification challenge guide</Link>, then use Auth login. The service does not accept inline <code>verifiedEmail</code> attestations.</p>
          <p className="mt-2">The same email or username can be registered in another app as a different account with its own password. The app-access check confirms whether the selected app owns the supplied user ID.</p>
          <p className="mt-2"><Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/identity/app-access">Continue to the app-access check →</Link></p>
        </Callout>

        <ApiEndpoint
          id="registration"
          method="POST"
          path="/v1/registration"
          title="Register an account"
          summary="Create a separate account owned by the app in X-App-Id. The account must complete email verification before sign-in."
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
