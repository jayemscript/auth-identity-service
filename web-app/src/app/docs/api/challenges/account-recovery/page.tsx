import type { Metadata } from "next";

import { ChallengePurposeDoc } from "@/components/site/challenge-purpose-doc";

export const metadata: Metadata = {
  title: "Account recovery challenge · API Reference",
  description: "Issue, verify, and apply an eligible account recovery challenge.",
};

export default function AccountRecoveryChallengePage() {
  return (
    <ChallengePurposeDoc
      slug="account-recovery"
      previous={{ title: "Account deletion", href: "/docs/api/challenges/account-deletion" }}
      next={{ title: "Account unlock", href: "/docs/api/challenges/account-unlock" }}
    />
  );
}
