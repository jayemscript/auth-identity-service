import type { Metadata } from "next";

import { UtilityEndpointDoc } from "@/components/site/utility-endpoint-doc";

export const metadata: Metadata = {
  title: "Account lock status utility · API Reference",
  description: "Read the current temporary sign-in lock for an app account.",
};

export default function AccountLockStatusPage() {
  return (
    <UtilityEndpointDoc
      slug="account-lock-status"
      previous={{ title: "App access check", href: "/docs/api/identity/app-access" }}
      next={{ title: "Email verification status", href: "/docs/api/utilities/email-verification-status" }}
    />
  );
}
