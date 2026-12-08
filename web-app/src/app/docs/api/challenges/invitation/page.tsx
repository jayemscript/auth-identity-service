import type { Metadata } from "next";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage, DocSection } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Invitation verification · API Reference",
  description: "Verify that an invitation recipient controls the email address for one app invitation.",
};

const headers = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";

export default function InvitationChallengePage() {
  return (
    <DocsPage
      title="Invitation verification challenge"
      description="Prove control of the invited email address for one invitation in the selected app."
    >
      <div className="space-y-5">
        <Callout title="The app owns the invitation flow">
          <p>
            The identity service returns a one-use proof to the trusted app backend. The app delivers it and builds any invitation link.
            Verification returns the recipient email and invitation ID directly. No sign-in session is required, so the recipient can verify before registering.
          </p>
          <p className="mt-2">
            The app keeps the invitation record and decides what access it grants. Before applying access, its backend should check that the invitation is still pending and that the signed-in app account uses the verified email.
          </p>
        </Callout>

        <DocSection title="Before you start">
          <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
            <li>Create and authorize the invitation in your app before asking for a proof.</li>
            <li>Use the same app credential and exact invitation ID for issue and verify.</li>
            <li>Proof tokens expire after 15 minutes, allow five failed attempts, and are held in process memory. Issue and verify on the same service instance.</li>
            <li>Reissuing for the same app and invitation ID replaces its earlier proof. Separate invitation IDs remain independent, including when they target the same email.</li>
            <li>Both responses include <code>Cache-Control: no-store</code>. Submit proof in the verify request body; keep it out of service URLs, logs, and analytics.</li>
          </ul>
        </DocSection>

        <ApiEndpoint
          id="invitation-issue"
          method="POST"
          path="/v1/challenges/invitation"
          title="1. Issue an invitation proof"
          summary="Pass the invitation ID from your app's pending invitation record and the invited email address."
          authorization="The active app credential for X-App-Id. No Bearer token is required."
          requestExample={`{
  "invitationId": "invite_merchant_01",
  "email": "sam@example.com"
}`}
          responseStatus={202}
          responseMeaning="The service created a token proof bound to this app, invitation ID, and normalized recipient email. Deliver the proof through your app's chosen flow."
          response={`{
  "message": "Challenge request accepted. Continue with proof verification when a proof is returned.",
  "data": {
    "challengeId": "token-challenge-id",
    "method": "token",
    "expiresAt": "<ISO date-time>",
    "proof": "<opaque-proof-token>",
    "recipientEmail": "sam@example.com"
  }
}`}
          errors={["400 · The email or invitationId is malformed.", "401 · The app credential is missing or invalid.", "403 · The shared service key cannot issue app challenges.", "429 · Five issue requests per minute for this app and normalized email were reached. Retry-After gives the wait.", "503 · CHALLENGE_SECRET or process memory is unavailable."]}
          rateLimit="Five invitation issues per minute per app and normalized email, plus the shared route and IP limits."
          curl={`curl --request POST 'http://localhost:7000/v1/challenges/invitation' \\
  ${headers} \\
  --data '{"invitationId":"invite_merchant_01","email":"sam@example.com"}'`}
        />

        <ApiEndpoint
          id="invitation-verify"
          method="POST"
          path="/v1/challenges/invitation/:challengeId/verify"
          title="2. Verify the invitation proof"
          summary="Submit the proof from the issue response and the same invitation ID. A valid proof is consumed once."
          authorization="Use the same active app credential used to issue the proof. No Bearer token is required."
          requestExample={`{
  "invitationId": "invite_merchant_01",
  "proof": "<opaque-proof-token-from-issue>"
}`}
          responseStatus={200}
          responseMeaning="The proof matched and was consumed. The returned email and invitation ID are the final identity service result. Your app can continue its own registration or sign-in and invitation acceptance flow."
          response={`{
  "message": "Invitation recipient verified.",
  "data": {
    "invitationId": "invite_merchant_01",
    "recipientEmail": "sam@example.com",
    "verifiedAt": "<ISO date-time>"
  }
}`}
          errors={["400 · The proof is invalid, expired, used, has reached its attempt limit, or is bound to another app or invitation ID.", "401 · The app credential is missing or invalid.", "403 · The shared service key cannot verify app challenges.", "429 · The shared request limit was reached. Retry-After gives the wait.", "503 · CHALLENGE_SECRET or process memory is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/challenges/invitation/replace-with-challenge-id/verify' \\
  ${headers} \\
  --data '{"invitationId":"invite_merchant_01","proof":"replace-with-proof-from-issue"}'`}
        />

        <DocSection title="Postman walkthrough">
          <ol className="list-decimal space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
            <li>Send the issue request with your app credential. Save <code>challengeId</code>, <code>proof</code>, and <code>invitationId</code> from the response.</li>
            <li>Send the verify request with that challenge ID in the URL and the same invitation ID and proof in the JSON body.</li>
            <li>Confirm that the verified email and invitation ID match your pending invitation. The consuming app then handles account registration or sign-in and applies its invitation rules.</li>
          </ol>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Repeat the same two requests with an email that has no account in this app and with an existing account's email. The identity service does not look up accounts for invitation challenges, so both addresses follow the same proof flow.
          </p>
        </DocSection>

        <ApiModulePagination
          previous={{ title: "New-device verification", href: "/docs/api/challenges/device-verification" }}
          next={{ title: "Set up an authenticator", href: "/docs/api/challenges/totp-enrollment" }}
        />
      </div>
    </DocsPage>
  );
}
