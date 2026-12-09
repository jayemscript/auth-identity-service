import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Utilities API",
  description: "Read helper endpoints for checking app-local account state.",
};

export default function UtilitiesApiPage() {
  return (
    <DocsPage
      description="Small read-only helpers for trusted app backends. These endpoints do not change account data or create a session."
      title="Utilities API"
    >
      <div className="space-y-6">
        <Callout title="When to check email verification">
          <p>After email registration, use the returned <code>userId</code> to check whether the email-verification challenge has been applied. This is useful when deciding whether to let the user continue onboarding or show a verify-email prompt. The route needs an app credential but no user session. It does not replace or change the response from sign-in.</p>
          <p className="mt-2">The result reports email verification only. Phone accounts use their own phone-verification state and may return <code>emailVerified: false</code> when they have no email address.</p>
        </Callout>

        <Callout title="Use lock status in a known-account flow">
          <p>For an account your app has already identified, show the lock expiry or offer the <Link className="underline underline-offset-4" href="/docs/api/challenges/account-unlock">account-unlock challenge</Link>. Deliver the requested OTP or token only when that challenge returns a non-null <code>proof</code>. In public recovery forms, keep the message generic. The status can change after this read, so the unlock challenge checks eligibility again.</p>
        </Callout>

        <ApiEndpoint
          id="account-lock-status"
          method="GET"
          path="/v1/utilities/account-lock-status/:userId"
          title="Check account lock status"
          summary="Read the current temporary sign-in lock for an active account owned by the app selected in X-App-Id. The response includes Cache-Control: no-store."
          authorization="The active app credential for the app in X-App-Id. No user Bearer token or request body is needed."
          request="Put the account UUID returned by registration in the path. An unknown, deleted, or other app's account receives the same 404 response."
          requestFields={[
            { field: "userId", example: "user-id-from-registration", description: "The UUID returned by POST /v1/registration or POST /v1/registration/phone/complete." },
          ]}
          responseStatus={200}
          responseMeaning="A true result includes the latest active lock expiry. An unlocked account returns false and null."
          response={`{
  "message": "Account lock status returned.",
  "data": {
    "locked": true,
    "lockedUntil": "<UTC ISO 8601 timestamp>"
  }
}`}
          errors={[
            "400 · userId is not a valid UUID.",
            "401 · The app credential is missing or invalid.",
            "403 · The shared service key cannot be used for this operation.",
            "404 · No active account was found in this app.",
            "429 · The shared rate limit was reached. Follow Retry-After.",
          ]}
          curl={`curl --request GET 'http://localhost:7000/v1/utilities/account-lock-status/replace-with-user-id' \\
  --header 'X-App-Id: your-app-slug' \\
  --header 'X-API-Key: your-credential-id.your-secret'`}
        />

        <CodeBlock label="Unlocked account · HTTP 200">{`{
  "message": "Account lock status returned.",
  "data": {
    "locked": false,
    "lockedUntil": null
  }
}`}</CodeBlock>

        <ApiEndpoint
          id="email-verification-status"
          method="GET"
          path="/v1/utilities/email-verification-status/:userId"
          title="Check email verification status"
          summary="Return the email verification state for an active account owned by the app selected in X-App-Id. The response includes Cache-Control: no-store."
          authorization="The active app credential for the app in X-App-Id. No user Bearer token or request body is needed."
          request="Put the userId returned by registration in the path. An unknown, deleted, or other app's account receives the same 404 response."
          requestFields={[
            { field: "userId", example: "user-id-from-registration", description: "The UUID returned by POST /v1/registration or POST /v1/registration/phone/complete." },
          ]}
          responseStatus={200}
          responseMeaning="emailVerified is true only when this app account has an email address and email_verified_at is set."
          response={`{
  "message": "Email verification status returned.",
  "data": {
    "emailVerified": true,
    "emailVerifiedAt": "<ISO 8601 timestamp>"
  }
}`}
          errors={[
            "400 · userId is not a valid UUID.",
            "401 · The app credential is missing or invalid.",
            "403 · The shared service key cannot be used for this operation.",
            "404 · No active account was found in this app.",
            "429 · The shared rate limit was reached. Follow Retry-After.",
          ]}
          curl={`curl --request GET 'http://localhost:7000/v1/utilities/email-verification-status/replace-with-user-id' \\
  --header 'X-App-Id: your-app-slug' \\
  --header 'X-API-Key: your-credential-id.your-secret'`}
        />

        <CodeBlock label="Unverified or email-less account · HTTP 200">{`{
  "message": "Email verification status returned.",
  "data": {
    "emailVerified": false,
    "emailVerifiedAt": null
  }
}`}</CodeBlock>

        <Callout title="Verification becomes true after apply">
          <p>Issuing or verifying an email challenge does not change the account. Call this utility after <code>PUT /v1/registration/:userId/email-verification</code> succeeds to read the updated status. See the <Link className="underline underline-offset-4" href="/docs/api/challenges/email-verification">Email verification challenge</Link> guide for the full flow.</p>
        </Callout>

        <ApiModulePagination
          previous={{ title: "App access check", href: "/docs/api/identity/app-access" }}
          next={{ title: "Challenges API", href: "/docs/api/challenges" }}
        />
      </div>
    </DocsPage>
  );
}
