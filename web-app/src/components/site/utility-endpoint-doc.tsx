import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocsPage } from "@/components/site/docs-layout";

export type UtilitySlug = "account-lock-status" | "email-verification-status";

const sharedErrors = [
  "400 · userId is not a valid UUID.",
  "401 · The app credential is missing or invalid.",
  "403 · The shared service key cannot be used for this operation.",
  "404 · No active account was found in this app.",
  "429 · The shared rate limit was reached. Follow Retry-After.",
];

export function UtilityEndpointDoc({
  slug,
  previous,
  next,
}: {
  slug: UtilitySlug;
  previous?: { title: string; href: string };
  next?: { title: string; href: string };
}) {
  const isLockStatus = slug === "account-lock-status";
  const title = isLockStatus ? "Account lock status" : "Email verification status";
  const path = `/v1/utilities/${slug}/:userId`;
  const responseKey = isLockStatus ? "locked" : "emailVerified";
  const responseTimestamp = isLockStatus ? "lockedUntil" : "emailVerifiedAt";

  return (
    <DocsPage
      description={isLockStatus
        ? "Read whether an app-owned account currently has a temporary sign-in lock."
        : "Read whether an app-owned account's email verification has been applied."}
      title={title}
    >
      <div className="space-y-6">
        <Link className="inline-flex rounded-sm text-sm font-medium text-foreground underline decoration-primary/60 underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/docs/api/utilities">
          ← All utilities
        </Link>

        {isLockStatus ? (
          <Callout title="Use lock status in a known-account flow">
            <p>For an account your app has already identified, show the lock expiry or offer the <Link className="underline underline-offset-4" href="/docs/api/challenges/account-unlock">account-unlock challenge</Link>. Deliver the requested OTP or token only when that challenge returns a non-null <code>proof</code>. In public recovery forms, keep the message generic. The status can change after this read, so the unlock challenge checks eligibility again.</p>
          </Callout>
        ) : (
          <Callout title="When to check email verification">
            <p>After email registration, use the returned <code>userId</code> to check whether the email-verification challenge has been applied. This helps decide whether to continue onboarding or show a verify-email prompt. The route needs an app credential but no user session, and it does not replace or change the response from sign-in.</p>
            <p className="mt-2">The result reports email verification only. Phone accounts use their own phone-verification state and may return <code>emailVerified: false</code> when they have no email address.</p>
          </Callout>
        )}

        <ApiEndpoint
          id={slug}
          method="GET"
          path={path}
          title={`Check ${isLockStatus ? "account lock" : "email verification"} status`}
          summary={isLockStatus
            ? "Read the current temporary sign-in lock for an active account owned by the app selected in X-App-Id. The response includes Cache-Control: no-store."
            : "Return the email verification state for an active account owned by the app selected in X-App-Id. The response includes Cache-Control: no-store."}
          authorization="The active app credential for the app in X-App-Id. No user Bearer token or request body is needed."
          request="Put the userId returned by registration in the path. An unknown, deleted, or other app's account receives the same 404 response."
          requestFields={[
            { field: "userId", example: "user-id-from-registration", description: "The UUID returned by POST /v1/registration or POST /v1/registration/phone/complete." },
          ]}
          responseStatus={200}
          responseMeaning={isLockStatus
            ? "A true result includes the latest active lock expiry. An unlocked account returns false and null."
            : "emailVerified is true only when this app account has an email address and email_verified_at is set."}
          response={`{
  "message": "${isLockStatus ? "Account lock status" : "Email verification status"} returned.",
  "data": {
    "${responseKey}": true,
    "${responseTimestamp}": "${isLockStatus ? "<UTC ISO 8601 timestamp>" : "<ISO 8601 timestamp>"}"
  }
}`}
          errors={sharedErrors}
          curl={`curl --request GET 'http://localhost:7000${path.replace(":userId", "replace-with-user-id")}' \\
  --header 'X-App-Id: your-app-slug' \\
  --header 'X-API-Key: your-credential-id.your-secret'`}
        />

        {isLockStatus ? (
          <CodeBlock label="Unlocked account · HTTP 200">{`{
  "message": "Account lock status returned.",
  "data": {
    "locked": false,
    "lockedUntil": null
  }
}`}</CodeBlock>
        ) : (
          <>
            <CodeBlock label="Unverified or email-less account · HTTP 200">{`{
  "message": "Email verification status returned.",
  "data": {
    "emailVerified": false,
    "emailVerifiedAt": null
  }
}`}</CodeBlock>
            <Callout title="An email-less account may also return false">
              <p className="mt-2">A phone-only account may also return this state because it has no email address.</p>
            </Callout>
            <Callout title="Verification becomes true after apply">
              <p>Issuing or verifying an email challenge does not change the account. Call this utility after <code>PUT /v1/registration/:userId/email-verification</code> succeeds to read the updated status. See the <Link className="underline underline-offset-4" href="/docs/api/challenges/email-verification">Email verification challenge</Link> guide for the full flow.</p>
            </Callout>
          </>
        )}

        <ApiModulePagination previous={previous} next={next} />
      </div>
    </DocsPage>
  );
}
