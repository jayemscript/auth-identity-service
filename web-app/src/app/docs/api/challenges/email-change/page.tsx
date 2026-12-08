import type { Metadata } from "next";

import { ChallengePurposeDoc } from "@/components/site/challenge-purpose-doc";

export const metadata: Metadata = {
  title: "Email change challenge · API Reference",
  description: "Issue, verify, and apply an email change challenge.",
};

export default function EmailChangeChallengePage() {
  return (
    <ChallengePurposeDoc
      slug="email-change"
      previous={{ title: "Password reset", href: "/docs/api/challenges/password-reset" }}
      next={{ title: "Username change", href: "/docs/api/challenges/username-change" }}
    />
  );
}
