import type { Metadata } from "next";

import { UtilityEndpointDoc } from "@/components/site/utility-endpoint-doc";

export const metadata: Metadata = {
  title: "Email verification status utility · API Reference",
  description: "Check whether email verification has been applied for an app account.",
};

export default function EmailVerificationStatusPage() {
  return (
    <UtilityEndpointDoc
      slug="email-verification-status"
      previous={{ title: "Account lock status", href: "/docs/api/utilities/account-lock-status" }}
      next={{ title: "Account information", href: "/docs/api/utilities/account-info" }}
    />
  );
}
