import type { Metadata } from "next";

import { ChallengePurposeDoc } from "@/components/site/challenge-purpose-doc";

export const metadata: Metadata = {
  title: "Email verification challenge · API Reference",
  description: "Issue, verify, and apply an email verification challenge.",
};

export default function EmailVerificationChallengePage() {
  return (
    <ChallengePurposeDoc
      slug="email-verification"
      previous={{ title: "Challenges overview", href: "/docs/api/challenges" }}
      next={{ title: "Password reset", href: "/docs/api/challenges/password-reset" }}
    />
  );
}
