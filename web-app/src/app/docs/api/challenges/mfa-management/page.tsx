import type { Metadata } from "next";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Manage MFA and backup codes · API Reference",
  description: "Read MFA status, replace backup codes, and disable the active MFA method.",
};

const headers = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Authorization: Bearer your-access-token'";
const recentMfa = "The app credential, a matching access token from a session that passed MFA within the past ten minutes, and the current password.";
const passwordBody = '{ "password": "replace-with-current-password" }';

export default function MfaManagementPage() {
  return (
    <DocsPage
      title="Manage MFA and backup codes"
      description="Show an account’s MFA status, replace its backup codes, or disable its active MFA method."
    >
      <div className="space-y-5">
        <Callout title="Use a recent MFA sign-in for changes">
          <p>To regenerate codes or disable MFA, first sign in with the current password and complete MFA if your current session passed MFA more than ten minutes ago. Keep the access token from that sign-in and send the current password with the change request.</p>
        </Callout>

        <ApiEndpoint
          id="mfa-status"
          method="GET"
          path="/v1/mfa"
          title="Read MFA status"
          summary="Read the signed-in account’s enrolled method and remaining backup code count."
          authorization="The app credential and a matching user access token."
          request="No request body."
          responseStatus={200}
          response={`{
  "message": "Here is your MFA status.",
  "data": {
    "enabled": true,
    "method": "totp",
    "unusedBackupCodeCount": 10
  }
}`}
          errors={["401 · The app credential or user session is invalid.", "429 · Too many requests. Follow Retry-After.", "503 · MFA status is temporarily unavailable."]}
          curl={`curl --request GET 'http://localhost:7000/v1/mfa' \\
  ${headers}`}
        />

        <ApiEndpoint
          id="mfa-regenerate-backup-codes"
          method="POST"
          path="/v1/mfa/backup-codes/regenerate"
          title="Replace backup codes"
          summary="Generate a new set of ten backup codes and invalidate the previous set."
          authorization={recentMfa}
          requestExample={passwordBody}
          responseStatus={200}
          responseMeaning="Save the new codes now. They are displayed once."
          response={`{
  "message": "Your backup codes were replaced. Save the new codes; the previous codes no longer work.",
  "data": {
    "backupCodes": [
      "<backup-code-1>", "<backup-code-2>", "<backup-code-3>",
      "<backup-code-4>", "<backup-code-5>", "<backup-code-6>",
      "<backup-code-7>", "<backup-code-8>", "<backup-code-9>",
      "<backup-code-10>"
    ]
  }
}`}
          errors={["400 · The request is malformed.", "401 · The user session or password is invalid.", "403 · Sign in and complete MFA again before replacing the codes.", "429 · Too many requests. Follow Retry-After.", "503 · Backup codes could not be replaced temporarily."]}
          curl={`curl --request POST 'http://localhost:7000/v1/mfa/backup-codes/regenerate' \\
  ${headers} \\
  --header 'Content-Type: application/json' \\
  --data '${passwordBody}'`}
        />

        <ApiEndpoint
          id="mfa-disable"
          method="POST"
          path="/v1/mfa/disable"
          title="Disable MFA"
          summary="Remove the enrolled authenticator and invalidate its backup codes."
          authorization={recentMfa}
          requestExample={passwordBody}
          responseStatus={200}
          responseMeaning="MFA is disabled for this account, and its sessions are revoked. Sign in again."
          response={`{
  "message": "MFA has been disabled. Sign in again to create a new session.",
  "data": { "enabled": false }
}`}
          errors={["400 · The request is malformed.", "401 · The user session or password is invalid.", "403 · Sign in and complete MFA again before disabling it.", "429 · Too many requests. Follow Retry-After.", "503 · MFA could not be disabled temporarily."]}
          curl={`curl --request POST 'http://localhost:7000/v1/mfa/disable' \\
  ${headers} \\
  --header 'Content-Type: application/json' \\
  --data '${passwordBody}'`}
        />

        <ApiModulePagination
          previous={{ title: "Sign in with MFA", href: "/docs/api/challenges/mfa-sign-in" }}
          next={{ title: "Trusted devices", href: "/docs/api/challenges/trusted-devices" }}
        />
      </div>
    </DocsPage>
  );
}
