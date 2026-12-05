import type { Metadata } from "next";

import { ChallengePurposeDoc } from "@/components/site/challenge-purpose-doc";

export const metadata: Metadata = {
  title: "Account deletion challenge · API Reference",
  description: "Issue, verify, and apply an account deletion challenge.",
};

export default function AccountDeletionChallengePage() {
  return (
    <ChallengePurposeDoc
      slug="account-deletion"
      previous={{ title: "Username change", href: "/docs/api/challenges/username-change" }}
      next={{ title: "Account recovery", href: "/docs/api/challenges/account-recovery" }}
    />
  );
}
