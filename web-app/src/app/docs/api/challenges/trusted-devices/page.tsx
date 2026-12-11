import type { Metadata } from "next";
import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Trusted devices · API Reference",
  description: "List devices that passed the mailbox check or require a device to verify again.",
};

const headers = "--header 'X-App-Id: your-app-slug' --header 'X-API-Key: your-credential-id.your-secret' --header 'Authorization: Bearer your-access-token'";
const authorization = "The app credential and a matching user access token.";

export default function TrustedDevicesPage() {
  return (
    <DocsPage
      title="Trusted devices"
      description="Manage the devices that can skip the mailbox check for the signed-in account in this app."
    >
      <div className="space-y-5">
        <Callout title="Device trust and MFA are separate checks">
          <p>A device becomes trusted after its email device proof and, when the account has MFA, successful MFA completion. A trusted device skips the mailbox check on later password sign-ins through <code>/v1/auth/device-verification</code>. An account with MFA still completes MFA for every new sign-in.</p>
          <p className="mt-2">See <Link className="underline underline-offset-4" href="/docs/api/challenges/device-verification">new-device verification</Link> for the full flow and <Link className="underline underline-offset-4" href="/docs/api/challenges/mfa-sign-in">MFA sign-in</Link> for completion requests.</p>
        </Callout>

        <ApiEndpoint
          id="trusted-devices-list"
          method="GET"
          path="/v1/auth/trusted-devices"
          title="List trusted devices"
          summary="List devices verified against the current account credential version. Observed or previously trusted devices are excluded."
          authorization={authorization}
          request="Use optional query parameters limit (1–100, default 20) and offset (default 0)."
          responseStatus={200}
          responseMeaning="Use the returned id to forget this device. It is the service’s device record ID, separate from the deviceId your app supplies at sign-in."
          response={`{
          "message": "Here are your currently trusted devices.",
  "data": [
    {
      "id": "f3d89d7d-ff42-45aa-8c45-093079399d9b",
      "firstSeenAt": "<ISO date-time>",
      "lastSeenAt": "<ISO date-time>"
    }
  ]
}`}
          errors={["400 · limit or offset is invalid.", "401 · The app credential or user session is invalid.", "429 · Too many requests. Follow Retry-After.", "503 · The device list is temporarily unavailable."]}
          curl={`curl --request GET 'http://localhost:7000/v1/auth/trusted-devices?limit=20&offset=0' \\
  ${headers}`}
        />

        <ApiEndpoint
          id="trusted-devices-forget"
          method="DELETE"
          path="/v1/auth/trusted-devices/:deviceId"
          title="Forget a trusted device"
          summary="Clear device verification and revoke the account’s sessions that are tied to that device. Its next device verification sign-in will require mailbox proof again."
          authorization={authorization}
          request="Use the id returned by the trusted device list as the deviceId path parameter. No request body."
          responseStatus={200}
          responseMeaning="A result of 1 means the service cleared trust for the device. A result of 0 means there was no matching trusted device to clear for this account."
          response={`{
  "message": "The trusted device was forgotten and its sessions were ended.",
  "data": { "forgotten": 1 }
}`}
          errors={["400 · The device record ID is malformed.", "401 · The app credential or user session is invalid.", "429 · Too many requests. Follow Retry-After.", "503 · The device could not be forgotten temporarily."]}
          curl={`curl --request DELETE 'http://localhost:7000/v1/auth/trusted-devices/f3d89d7d-ff42-45aa-8c45-093079399d9b' \\
  ${headers}`}
        />

        <ApiModulePagination
          previous={{ title: "Manage MFA and backup codes", href: "/docs/api/challenges/mfa-management" }}
          next={{ title: "Auth API", href: "/docs/api/auth" }}
        />
      </div>
    </DocsPage>
  );
}
