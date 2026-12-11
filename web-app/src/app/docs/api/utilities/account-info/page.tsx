import type { Metadata } from "next";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocsPage, DocSection } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Account information utility · API Reference",
  description: "Read safe identity and sign-in contact details for an app-local account.",
};

const sharedErrors = [
  "400 · userId is not a valid UUID.",
  "401 · The app credential is missing or invalid.",
  "403 · The shared service key cannot be used for this operation.",
  "404 · No active account was found in this app. The same response is used for unknown, deleted, and other-app accounts.",
  "429 · The shared rate limit was reached. Follow Retry-After.",
  "503 · The account information service is temporarily unavailable.",
];

export default function AccountInfoUtilityPage() {
  return (
    <DocsPage
      title="Account information"
      description="Read the profile, login contact, and verification state for an active account owned by your app."
    >
      <div className="space-y-6">
        <Callout title="Call this from your trusted backend">
          <p>Use the account UUID returned by registration. This read-only endpoint needs the app credential but no user session, so it can help during onboarding before sign-in.</p>
          <p className="mt-2">Keep <code>X-API-Key</code> and this response on your server. Do not expose your app key or contact details in a public client, URL, analytics event, or log. The endpoint returns no password hashes, tokens, API keys, MFA secrets, or other credential material.</p>
        </Callout>

        <ApiEndpoint
          id="account-info"
          method="GET"
          path="/v1/utilities/account-info/:userId"
          title="Get account information"
          summary="Return only the selected account identity and login-contact fields. The query is scoped to the app selected by X-App-Id and excludes deleted accounts."
          authorization="The active app credential for the app in X-App-Id. No user Bearer token or request body is needed."
          request="Put the UUID returned by POST /v1/registration or POST /v1/registration/phone/complete in the path. The response includes Cache-Control: no-store."
          requestFields={[
            { field: "userId", example: "UUID from registration", description: "The account UUID to read. It must belong to the app authenticated by X-App-Id." },
          ]}
          responseStatus={200}
          responseMeaning="The message is the response envelope. The data object contains account fields. Null means that optional contact, username, or verification timestamp is not present."
          response={`{
  "message": "Account information returned.",
  "data": {
    "userId": "7a2c6754-2928-4c3a-8818-4e3f6b6d2e21",
    "name": "Sam Example",
    "username": "sam-example",
    "email": "sam@example.com",
    "loginPhoneNumber": null,
    "loginMethod": "email",
    "emailVerified": true,
    "emailVerifiedAt": "2026-12-10T09:30:00.000Z",
    "loginPhoneVerified": false,
    "loginPhoneVerifiedAt": null,
    "status": "active",
    "createdAt": "2026-12-10T09:00:00.000Z"
  }
}`}
          errors={sharedErrors}
          curl={`curl --request GET 'http://localhost:7000/v1/utilities/account-info/replace-with-user-id' \\
  --header 'X-App-Id: your-app-slug' \\
  --header 'X-API-Key: your-credential-id.your-secret'`}
        />

        <DocSection title="Response fields">
          <dl className="grid gap-2 sm:grid-cols-2">
            <div><dt><code>userId</code>, <code>name</code>, <code>username</code></dt><dd>Account UUID, display name, and optional username.</dd></div>
            <div><dt><code>email</code>, <code>loginPhoneNumber</code>, <code>loginMethod</code></dt><dd>Stored contact details and whether the account signs in with email or phone.</dd></div>
            <div><dt><code>emailVerified</code>, <code>emailVerifiedAt</code></dt><dd>Email verification state and its UTC timestamp. Missing or unverified email returns <code>false</code> and <code>null</code>.</dd></div>
            <div><dt><code>loginPhoneVerified</code>, <code>loginPhoneVerifiedAt</code></dt><dd>Login phone verification state and its UTC timestamp. Missing or unverified phone returns <code>false</code> and <code>null</code>.</dd></div>
            <div><dt><code>status</code></dt><dd>The stored account status. Use the separate app-access and account-lock utilities for those checks.</dd></div>
            <div><dt><code>createdAt</code></dt><dd>Account creation time as a UTC ISO 8601 timestamp.</dd></div>
          </dl>
          <p>All timestamps use UTC ISO 8601 format. The response describes the account at the time of the read; it does not change account state.</p>
        </DocSection>

        <DocSection title="Other account examples">
          <p>The envelope stays the same for every account. Only the values inside <code>data</code> change.</p>
          <CodeBlock label="Unverified email account · HTTP 200">{`{
  "message": "Account information returned.",
  "data": {
    "userId": "a9e01c37-4d6d-4788-bd74-1831b395ab08",
    "name": "Taylor Example",
    "username": null,
    "email": "taylor@example.com",
    "loginPhoneNumber": null,
    "loginMethod": "email",
    "emailVerified": false,
    "emailVerifiedAt": null,
    "loginPhoneVerified": false,
    "loginPhoneVerifiedAt": null,
    "status": "active",
    "createdAt": "2026-12-10T10:15:00.000Z"
  }
}`}</CodeBlock>
          <CodeBlock label="Phone-only account · HTTP 200">{`{
  "message": "Account information returned.",
  "data": {
    "userId": "b7b59a7f-77b3-465f-80c3-c1a214557351",
    "name": "Jordan Example",
    "username": "jordan",
    "email": null,
    "loginPhoneNumber": "+6591234567",
    "loginMethod": "phone",
    "emailVerified": false,
    "emailVerifiedAt": null,
    "loginPhoneVerified": true,
    "loginPhoneVerifiedAt": "2026-12-10T11:00:00.000Z",
    "status": "active",
    "createdAt": "2026-12-10T10:50:00.000Z"
  }
}`}</CodeBlock>
        </DocSection>

        <ApiModulePagination
          previous={{ title: "Email verification status", href: "/docs/api/utilities/email-verification-status" }}
          next={{ title: "Challenges API", href: "/docs/api/challenges" }}
        />
      </div>
    </DocsPage>
  );
}
