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
  { field: "verifiedEmail", example: "sam@example.com", description: "Optional proof supplied by a backend that already verified ownership. It requires users:verify-email and must match email after normalization. It records proof only for this app's grant." },
];

export const metadata: Metadata = {
  title: "Identity API",
  description: "Register accounts, confirm app-scoped email proof, and check app access.",
};

export default function IdentityApiPage() {
  return (
    <DocsPage
      description="Identity routes create shared user accounts and grant access to the app named in X-App-Id. Test each request directly with cURL or Postman."
      title="Identity API"
    >
      <div className="space-y-6">
        <p className="text-sm leading-7 text-muted-foreground">All operations use <code>X-App-Id</code> and <code>X-API-Key</code>. Each needs the listed credential scope. A user can share an account across apps, while app access and email verification are stored on a separate grant for each app.</p>
        <Callout title="How registration values are normalized">
          <p>The service trims the name and phone, trims and lowercases email and username, and trims and lowercases verifiedEmail before checking it against the account email. Passwords are passed as supplied and are not lowercased or trimmed. These changes do not alter the JSON property names.</p>
        </Callout>
        <Callout title="Registration and sign-in flow">
          <p>Registration always creates an account and an active grant for the app in <code>X-App-Id</code>. The app's <code>account.approval</code> policy controls sign-in. <code>auto_approve</code> allows sign-in without email proof. <code>email_verification</code> waits for this app's grant to be verified. Then use Auth login. Pass the returned userId to the app-access check when you need to confirm a grant.</p>
          <p className="mt-2">Use a credential with <code>users:register</code> or <code>users:create</code>. A consuming backend may include <code>verifiedEmail</code> after verifying ownership, or confirm the app grant through the email-verification route.</p>
          <p className="mt-2"><Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/identity/app-access">Continue to the app-access check →</Link></p>
        </Callout>

        <ApiEndpoint
          id="registration"
          method="POST"
          path="/v1/registration"
          title="Register an account"
          summary="Create an account and an active grant for this app. The app's account.approval policy determines whether sign-in requires email proof."
          authorization="App credential with users:register or users:create, or the shared API_KEY fallback."
          request="JSON body. Add verifiedEmail only when this backend has already confirmed ownership and its credential has the additional scope."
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
          errors={["400 · A required field, email, username, or password is invalid.", "401 · The app credential is missing or invalid.", "403 · The credential lacks both registration scopes, the app is unavailable, or supplied verifiedEmail does not match email or is out of scope.", "409 · The email or username already exists.", "422 · The account could not be created.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/registration' \\
  ${appHeaders} \\
  --data '{"name":"Sam Example","email":"sam@example.com","password":"replace-with-password","username":"sam_example","phone":"+1-555-0100"}'`}
        />

        <ApiEndpoint
          id="email-verification"
          method="PUT"
          path="/v1/registration/:userId/email-verification"
          title="Confirm email for this app"
          summary="Record proof on this user's active grant for the credential's app. The supplied verifiedEmail must match the account email. Repeated confirmation preserves the original verification time."
          authorization="App credential with users:verify-email, or the shared API_KEY fallback."
          request="Path userId is the account's user ID. JSON body:"
          requestExample={`{
  "verifiedEmail": "sam@example.com"
}`}
          requestFields={[
            { field: "verifiedEmail", example: "sam@example.com", description: "The verified address for this account. The service trims and lowercases it, then requires it to match the account email." },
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
          errors={["400 · verifiedEmail is missing or invalid.", "401 · The credential is missing or invalid.", "403 · The credential lacks users:verify-email, the normalized email does not match, or the user has no active grant in this app.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request PUT 'http://localhost:7000/v1/registration/replace-with-user-id/email-verification' \\
  ${appHeaders} \\
  --data '{"verifiedEmail":"sam@example.com"}'`}
        />

        <ApiModulePagination
          previous={{ title: "Auth sessions", href: "/docs/api/auth/sessions" }}
          next={{ title: "App access check", href: "/docs/api/identity/app-access" }}
        />
      </div>
    </DocsPage>
  );
}
