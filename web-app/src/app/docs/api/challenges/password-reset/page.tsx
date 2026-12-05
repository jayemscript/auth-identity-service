import type { Metadata } from "next";

import { ChallengePurposeDoc } from "@/components/site/challenge-purpose-doc";

export const metadata: Metadata = {
  title: "Password reset challenge · API Reference",
  description: "Issue, verify, and apply a password reset challenge.",
};

export default function PasswordResetChallengePage() {
  return (
    <ChallengePurposeDoc
      slug="password-reset"
      previous={{ title: "Email verification", href: "/docs/api/challenges/email-verification" }}
      next={{ title: "Email change", href: "/docs/api/challenges/email-change" }}
    />
  );
}
