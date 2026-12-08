import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage, DocSection } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Passwordless sign-in · API Reference",
  description: "Sign in an existing app account with an email OTP or app-owned magic link.",
};

const headers = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";

export default function PasswordlessLoginPage() {
  return (
    <DocsPage
      title="Passwordless sign-in challenge"
      description="Use an OTP or token to sign in an existing verified account in the selected app."
    >
      <div className="space-y-5">
        <Callout title="The app handles delivery">
          <p>The issue response gives the trusted app backend the proof and recipient. The identity service does not send email or build links. Postman can use the proof directly from the response.</p>
          <p className="mt-2">An otherwise eligible account with an unverified email receives <code>403 Forbidden</code>; complete email verification first. A matching soft-deleted account receives <code>403 Forbidden</code> with code <code>ACCOUNT_DELETED</code> and its deletion time. Unknown, locked, inactive, banned, and otherwise ineligible addresses still receive the opaque 202 response with <code>proof</code> and <code>recipientEmail</code> set to <code>null</code>.</p>
          <p className="mt-2">Run these challenge routes on one service instance and keep issue, verify, and complete on it. Action tokens are stored in process memory, including after OTP verification. A restart clears action tokens; token proofs are cleared too, while unexpired OTP proofs remain in PostgreSQL.</p>
        </Callout>

        <DocSection title="Before you start">
          <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
            <li>Use the selected app's registered credential. No user session is needed.</li>
            <li>The account must already exist in this app, be active, and have a verified email.</li>
            <li>An account with MFA must also <Link className="underline underline-offset-4" href="/docs/api/challenges/mfa-sign-in">complete MFA sign-in</Link> after mailbox proof.</li>
            <li>An active S01 temporary login lock blocks completion until it expires or is cleared.</li>
            <li>OTP proofs expire after five minutes. Token proofs expire after 15 minutes. Both allow five attempts; action tokens expire within five minutes.</li>
            <li>An optional <code>deviceId</code> must be sent again at verify and complete. Omit it at issue to allow a link to be completed on another device.</li>
          </ul>
        </DocSection>

        <ApiEndpoint
          id="passwordless-email-otp-issue"
          method="POST"
          path="/v1/auth/passwordless/email-otp"
          title="1a. Request an email OTP"
          summary="Prepare an OTP challenge. The app backend decides how to deliver the returned code."
          authorization="The active app credential for X-App-Id. No Bearer token is required."
          requestExample={`{
  "email": "sam@example.com"
}`}
          responseStatus={202}
          responseMeaning="An eligible account receives the OTP and recipient for the trusted app backend. Unknown and other ineligible addresses receive the same fields with proof and recipientEmail set to null. An otherwise eligible unverified account receives 403; a matching soft-deleted account receives 403 with its deletion timestamp."
          response={`{
  "message": "Challenge request accepted. Continue with proof verification when a proof is returned.",
  "data": {
    "challengeId": "otp-challenge-id",
    "method": "otp",
    "expiresAt": "<ISO date-time>",
    "proof": "123456",
    "recipientEmail": "sam@example.com"
  }
}`}
          errors={["400 · The email or deviceId is invalid.", "401 · The app credential is missing or invalid.", "403 · Verify the account email before requesting passwordless sign-in, or handle ACCOUNT_DELETED and its deletedAt timestamp.", "429 · Five requests per app and normalized email per minute were reached; Retry-After gives the wait.", "503 · Challenge storage or configuration is unavailable."]}
          rateLimit="Five issue requests per minute per app and normalized email, plus the shared route and IP limits."
          curl={`curl --request POST 'http://localhost:7000/v1/auth/passwordless/email-otp' \\
  ${headers} \\
  --data '{"email":"sam@example.com"}'`}
        />

        <ApiEndpoint
          id="passwordless-magic-link-issue"
          method="POST"
          path="/v1/auth/passwordless/magic-link"
          title="1b. Request a magic-link token"
          summary="Prepare a token proof. The app builds its own link and redeems this proof through the verify and complete requests."
          authorization="The active app credential for X-App-Id. No Bearer token is required."
          requestExample={`{
  "email": "sam@example.com"
}`}
          responseStatus={202}
          responseMeaning="The response shape is the same as the OTP route. The proof is an opaque token instead of a six-digit code."
          response={`{
  "message": "Challenge request accepted. Continue with proof verification when a proof is returned.",
  "data": {
    "challengeId": "token-challenge-id",
    "method": "token",
    "expiresAt": "<ISO date-time>",
    "proof": "<opaque-token>",
    "recipientEmail": "sam@example.com"
  }
}`}
          errors={["400 · The email or deviceId is invalid.", "401 · The app credential is missing or invalid.", "429 · Five requests per app and normalized email per minute were reached; Retry-After gives the wait.", "503 · Token memory or challenge configuration is unavailable."]}
          rateLimit="Shares the five issue requests per minute per app and normalized email with the OTP route."
          curl={`curl --request POST 'http://localhost:7000/v1/auth/passwordless/magic-link' \\
  ${headers} \\
  --data '{"email":"sam@example.com"}'`}
        />

        <ApiEndpoint
          id="passwordless-verify"
          method="POST"
          path="/v1/auth/passwordless/:challengeId/verify"
          title="2. Verify the proof"
          summary="Exchange the OTP or token from the issue response for a short-lived action token. This does not create a session."
          authorization="Use the same active app credential used to request the challenge."
          requestExample={`{
  "proof": "123456"
}`}
          responseStatus={200}
          responseMeaning="The proof was accepted once. Use the action token to continue sign-in."
          response={`{
  "message": "Challenge proof verified. Use the action token to finish signing in.",
  "data": {
    "actionToken": "<short-lived-action-token>",
    "expiresAt": "<ISO date-time>"
  }
}`}
          errors={["400 · The proof is invalid, expired, exhausted, or already used.", "401 · The app credential is invalid.", "429 · The shared request limit was reached.", "503 · Challenge storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/passwordless/replace-with-challenge-id/verify' \\
  ${headers} \\
  --data '{"proof":"123456"}'`}
        />

        <ApiEndpoint
          id="passwordless-complete"
          method="POST"
          path="/v1/auth/passwordless/:challengeId/complete"
          title="3. Complete sign-in"
          summary="Consume the action token and continue sign-in for an eligible, unlocked account."
          authorization="Use the same active app credential used to issue and verify the challenge."
          requestExample={`{
  "actionToken": "replace-with-action-token"
}`}
          responseStatus={201}
          responseMeaning="An account without MFA receives a session and tokens. An MFA-enrolled account receives 202 with data.code MFA_REQUIRED and a pending token."
          response={`{
  "message": "Welcome, Sam! You are signed in.",
  "data": {
    "sessionId": "session-id",
    "accessToken": "<access-token>",
    "refreshToken": "<refresh-token>",
    "accessTokenExpiresAt": "<ISO date-time>",
    "refreshTokenExpiresAt": "<ISO date-time>"
  }
}`}
          errors={["400 · The action token is invalid, expired, or already used.", "401 · The account has an active lock or is not eligible to sign in.", "409 · The verified account or credential state changed; request a new challenge.", "429 · The shared request limit was reached.", "503 · The session could not be created temporarily."]}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/passwordless/replace-with-challenge-id/complete' \\
  ${headers} \\
  --data '{"actionToken":"replace-with-action-token"}'`}
        />

        <ApiModulePagination
          previous={{ title: "Account unlock", href: "/docs/api/challenges/account-unlock" }}
          next={{ title: "New-device verification", href: "/docs/api/challenges/device-verification" }}
        />
      </div>
    </DocsPage>
  );
}
