import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Manage MFA and backup codes · API Reference",
  description: "Read enrolled MFA methods, remove one method, replace backup codes, or disable MFA.",
};

const headers = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Authorization: Bearer your-access-token'";
const recentMfa = "The app credential, a matching access token from a session that passed MFA within the past ten minutes, and the current password.";
const passwordBody = '{ "password": "replace-with-current-password" }';

export default function MfaManagementPage() {
  return (
    <DocsPage
      title="Manage MFA and backup codes"
      description="Show an account’s enrolled methods, remove one method, replace backup codes, or disable MFA."
    >
      <div className="space-y-5">
        <Callout title="Lost authenticator">
          <p>Users who can still use a backup code or another enrolled factor should sign in with it before changing MFA. If TOTP and backup codes are unavailable, the trusted app can offer <Link className="underline underline-offset-4" href="/docs/api/challenges/totp-recovery">self-service email recovery</Link>. It replaces TOTP and backup codes and requires a fresh sign-in.</p>
        </Callout>
        <Callout title="Use a recent MFA sign-in for changes">
          <p>To remove a method, regenerate backup codes, or disable MFA, use the current password and an access token from a session that passed MFA within the last ten minutes. Removing a method keeps the other methods enabled and revokes the account’s sessions.</p>
        </Callout>

        <ApiEndpoint
          id="mfa-status"
          method="GET"
          path="/v1/mfa"
          title="Read MFA status"
          summary="Read every enrolled method and the remaining backup code count."
          authorization="The app credential and a matching user access token."
          request="No request body."
          responseStatus={200}
          response={`{
  "message": "Here is your MFA status.",
  "data": {
    "enabled": true,
    "methods": ["totp", "sms", "passkey"],
    "method": null,
    "unusedBackupCodeCount": 10
  }
}`}
          errors={["401 · The app credential or user session is invalid.", "429 · Too many requests. Follow Retry-After.", "503 · MFA status is temporarily unavailable."]}
          curl={`curl --request GET 'http://localhost:7000/v1/mfa' \\
  ${headers}`}
        />

        <ApiEndpoint
          id="mfa-remove-method"
          method="POST"
          path="/v1/mfa/methods/:method/remove"
          title="Remove one MFA method"
          summary="Remove TOTP, SMS, or all passkey credentials while keeping at least one other method enabled."
          authorization={recentMfa}
          requestExample={passwordBody}
          responseStatus={200}
          responseMeaning="The selected method is removed, all current sessions are revoked, and the response lists the methods left enabled. The user must sign in again."
          response={`{
  "message": "The MFA method was removed. Sign in again with one of the remaining methods.",
  "data": {
    "methods": ["totp", "passkey"],
    "signInRequired": true
  }
}`}
          errors={["400 · The method or request body is invalid.", "401 · The user session or current password is invalid.", "403 · Complete MFA again before changing methods.", "409 · The method is not enabled or is the last enabled method.", "429 · Too many requests. Follow Retry-After.", "503 · The MFA method could not be removed temporarily."]}
          curl={`curl --request POST 'http://localhost:7000/v1/mfa/methods/sms/remove' \\
  ${headers} \\
  --header 'Content-Type: application/json' \\
  --data '${passwordBody}'`}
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
          summary="Remove all enrolled methods, passkey credentials, and backup codes."
          authorization={recentMfa}
          requestExample={passwordBody}
          responseStatus={200}
          responseMeaning="MFA is disabled for this account, and its sessions are revoked. Sign in again."
          response={`{
  "message": "All MFA methods and backup codes have been removed. Sign in again to create a new session.",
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
