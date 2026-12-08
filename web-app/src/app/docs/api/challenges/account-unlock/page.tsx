import type { Metadata } from "next";

import { ChallengePurposeDoc } from "@/components/site/challenge-purpose-doc";

export const metadata: Metadata = {
  title: "Account unlock challenge · API Reference",
  description: "Verify a mailbox and clear an eligible temporary app account lock.",
};

export default function AccountUnlockChallengePage() {
  return (
    <ChallengePurposeDoc
      slug="account-unlock"
      previous={{ title: "Account recovery", href: "/docs/api/challenges/account-recovery" }}
      next={{ title: "Passwordless sign-in", href: "/docs/api/challenges/passwordless-login" }}
    />
  );
}
