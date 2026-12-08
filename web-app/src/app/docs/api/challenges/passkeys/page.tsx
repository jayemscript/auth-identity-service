import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Passkeys · API Reference",
  description: "Register and use WebAuthn passkeys as the account’s MFA method.",
};

const userHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Authorization: Bearer your-access-token' --header 'Content-Type: application/json'";
const appHeaders = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Content-Type: application/json'";

export default function PasskeysPage() {
  return (
    <DocsPage
      title="Passkeys"
      description="Register WebAuthn credentials for an app-local account and use them to complete MFA sign-in."
    >
      <div className="space-y-5">
        <Callout title="Set up the relying party first">
          <p>Configure each app’s relying-party ID and exact browser origins on the identity service. The browser must use one of those origins. Registration and sign-in require user verification; a PIN or biometric stays on the user’s authenticator.</p>
          <CodeBlock label="MFA_PASSKEY_APPS_CONFIG example">{`{
  "merchant": {
    "rpId": "merchant.example.test",
    "origins": ["https://merchant.example.test"]
  }
}`}</CodeBlock>
        </Callout>

        <ApiEndpoint
          id="passkey-enroll-options"
          method="POST"
          path="/v1/mfa/passkey/options"
          title="Start passkey registration"
          summary="Create WebAuthn registration options for the signed-in app account."
          authorization="The app credential, a matching user access token, and the current password. First enrollment needs a session created in the last ten minutes. Replacing an active factor also needs an MFA check within the last ten minutes."
          requestExample={'{ "password": "replace-with-current-password" }'}
          responseStatus={201}
          responseMeaning="Pass options to the browser’s WebAuthn registration API. Keep ceremonyId and use it with the returned browser response."
          response={`{
  "message": "Use these WebAuthn creation options with the app origin configured for this app.",
  "data": {
    "ceremonyId": "replace-with-ceremony-id",
    "expiresAt": "<ISO date-time>",
    "options": { "challenge": "<challenge>", "rp": {}, "user": {}, "pubKeyCredParams": [] }
  }
}`}
          errors={["400 · The request is malformed.", "401 · The session or current password is invalid.", "403 · The session is too old or did not recently pass MFA.", "503 · The app’s passkey configuration or ceremony storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/mfa/passkey/options' \\
  ${userHeaders} \\
  --data '{"password":"replace-with-current-password"}'`}
        />

        <ApiEndpoint
          id="passkey-enroll-confirm"
          method="POST"
          path="/v1/mfa/passkey/confirm"
          title="Confirm passkey registration"
          summary="Verify the browser registration response against the stored challenge, app RP ID, and exact allowed origin."
          authorization="The same app credential and user session used to request the options."
          requestExample={`{
  "ceremonyId": "replace-with-ceremony-id",
  "response": "<browser RegistrationResponseJSON>"
}`}
          responseStatus={200}
          responseMeaning="The first MFA method returns recovery codes once. Adding passkey alongside TOTP or SMS preserves existing codes and returns an empty backupCodes array. Additional passkeys can be added when passkey is already enrolled; that response has signInRequired false."
          response={`{
  "message": "The passkey registration was confirmed.",
  "data": {
    "backupCodes": ["<backup-code-1>", "...", "<backup-code-10>"],
    "signInRequired": true
  }
}`}
          errors={["400 · The ceremony is invalid, expired, or the authenticator did not verify the user.", "401 · The user session is no longer active.", "409 · Account state changed or this passkey is already registered.", "429 · The app account reached the shared MFA verification limit. Follow Retry-After.", "503 · Passkey verification or storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/mfa/passkey/confirm' \\
  ${userHeaders} \\
  --data '{"ceremonyId":"replace-with-ceremony-id","response":{}}'`}
        />

        <ApiEndpoint
          id="passkey-signin-options"
          method="POST"
          path="/v1/auth/mfa/passkey/options"
          title="Request passkey sign-in options"
          summary="Start a passkey assertion ceremony for an MFA_REQUIRED continuation."
          authorization="The same app credential used for primary sign-in. No user session is required."
          requestExample={'{ "pendingToken": "replace-with-pending-token" }'}
          responseStatus={200}
          responseMeaning="Pass the options to the browser WebAuthn authentication API. Send the resulting assertion and ceremonyId with the pendingToken to POST /v1/auth/mfa/complete/passkey."
          response={`{
  "message": "Use these WebAuthn request options, then submit the assertion to the MFA completion route.",
  "data": {
    "ceremonyId": "replace-with-ceremony-id",
    "expiresAt": "<ISO date-time>",
    "options": { "challenge": "<challenge>", "rpId": "merchant.example.test", "allowCredentials": [] }
  }
}`}
          errors={["400 · The pending continuation is invalid or has no active passkey factor.", "429 · Too many MFA attempts. Follow Retry-After.", "503 · Passkey configuration or storage is unavailable."]}
          curl={`curl --request POST 'http://localhost:7000/v1/auth/mfa/passkey/options' \\
  ${appHeaders} \\
  --data '{"pendingToken":"replace-with-pending-token"}'`}
        />

        <Callout title="A browser or virtual authenticator is needed for success">
          <p>Postman can request options and exercise malformed, expired, wrong-app, and replay cases. Use a browser with a platform or virtual authenticator to complete a real registration and assertion. Finish MFA at <code>POST /v1/auth/mfa/complete/passkey</code> with the pending token, ceremony ID, and assertion. The <Link className="underline underline-offset-4" href="/docs/api/challenges/mfa-sign-in#mfa-complete-passkey">full completion request, session response, errors, and cURL example</Link> are on the MFA sign-in page.</p>
        </Callout>

        <ApiModulePagination
          previous={{ title: "SMS MFA", href: "/docs/api/challenges/sms-mfa" }}
          next={{ title: "Sign in with MFA", href: "/docs/api/challenges/mfa-sign-in" }}
        />
      </div>
    </DocsPage>
  );
}
