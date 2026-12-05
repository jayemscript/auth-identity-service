import type { Metadata } from "next";

import { ChallengePurposeDoc } from "@/components/site/challenge-purpose-doc";

export const metadata: Metadata = {
  title: "Username change challenge · API Reference",
  description: "Issue, verify, and apply a username change challenge.",
};

export default function UsernameChangeChallengePage() {
  return (
    <ChallengePurposeDoc
      slug="username-change"
      previous={{ title: "Email change", href: "/docs/api/challenges/email-change" }}
      next={{ title: "Account deletion", href: "/docs/api/challenges/account-deletion" }}
    />
  );
}
