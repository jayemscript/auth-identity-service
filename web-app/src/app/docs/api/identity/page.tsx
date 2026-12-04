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
  description: "Register accounts and confirm email proof for a specific app.",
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
          <p>Use public registration when the app allows self-registration, or internal registration from a trusted backend credential when the app allows backend-created accounts. If the app requires email verification, first verify ownership through the consuming app and call the email-verification route. Then use the Auth login endpoint. Pass the returned userId to the app-access check when you need to confirm a grant.</p>
          <p className="mt-2">Registration can create an unverified account. When an app requires email verification, sign-in waits until that app's grant has verified proof.</p>
          <p className="mt-2"><Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/api/identity/app-access">Continue to the app-access check →</Link></p>
        </Callout>

        <ApiEndpoint
          id="registration-public"
          method="POST"
          path="/v1/registration/public"
          title="Register through the app"
          summary="Create an account and an active grant for this app. Public registration is allowed when registration.mode is public or any."
          authorization="App credential with users:register, or the shared API_KEY fallback."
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
  "message": "Your account was created. You can now sign in to this app.",
  "data": { "userId": "user-id" }
}`}
          errors={["400 · A required field, email, username, or password is invalid.", "401 · The app credential is missing or invalid.", "403 · The credential lacks users:register, the app does not allow public registration, or supplied verifiedEmail does not match email or is out of scope.", "409 · The email or username already exists.", "422 · The account could not be created.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/registration/public' \\
  ${appHeaders} \\
  --data '{"name":"Sam Example","email":"sam@example.com","password":"replace-with-password","username":"sam_example","phone":"+1-555-0100"}'`}
        />

        <ApiEndpoint
          id="registration-internal"
          method="POST"
          path="/v1/registration/internal"
          title="Create an account from a trusted backend"
          summary="Create an account and active grant from a consuming app's backend. This route is allowed when registration.mode is any or disabled."
          authorization="App credential with users:create. The shared API_KEY fallback also works."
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
  "message": "The account was created successfully.",
  "data": { "userId": "user-id" }
}`}
          errors={["400 · A required field, email, username, or password is invalid.", "401 · The app credential is missing or invalid.", "403 · The credential lacks users:create, the app does not allow backend registration, or supplied verifiedEmail is invalid or out of scope.", "409 · The email or username already exists.", "422 · The account could not be created.", "429 · The shared rate limit was reached."]}
          rateLimit={defaultLimit}
          curl={`curl --request POST 'http://localhost:7000/v1/registration/internal' \\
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
