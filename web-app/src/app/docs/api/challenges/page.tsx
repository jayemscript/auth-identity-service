import type { Metadata } from "next";
import Link from "next/link";

import { ApiModulePagination } from "@/components/site/api-docs";
import { CHALLENGE_PURPOSE_DOCS } from "@/components/site/challenge-purpose-doc";
import { Callout, CodeBlock, DocsPage, DocSection } from "@/components/site/docs-layout";

const authenticationChallenges = [
  {
    slug: "passwordless-login",
    title: "Passwordless sign-in",
    description: "Sign in an existing verified app account with an email OTP or app-owned link.",
    methods: "OTP or token",
  },
  {
    slug: "device-verification",
    title: "New-device verification",
    description: "Ask for mailbox proof after a correct password when a device is not yet verified.",
    methods: "OTP or token",
  },
  {
    slug: "invitation",
    title: "Invitation verification",
    description: "Verify control of the invited email for one invitation in this app.",
    methods: "Token",
    scopeLabel: "invitation belongs to this app",
  },
  {
    slug: "totp-enrollment",
    title: "Set up an authenticator",
    description: "Turn on MFA by confirming two codes from different authenticator periods.",
    methods: "TOTP",
  },
  {
    slug: "totp-recovery",
    title: "Recover a lost authenticator",
    description: "Use a verified email OTP to replace TOTP, rotate backup codes, and sign in again.",
    methods: "Email OTP",
  },
  {
    slug: "sms-mfa",
    title: "Set up SMS MFA",
    description: "Verify a phone number and add app-delivered SMS as one of the account's MFA methods.",
    methods: "SMS OTP",
  },
  {
    slug: "passkeys",
    title: "Set up passkeys",
    description: "Register one or more WebAuthn credentials as an MFA method alongside TOTP or SMS.",
    methods: "Passkey",
  },
  {
    slug: "mfa-sign-in",
    title: "Sign in with MFA",
    description: "Finish a pending sign-in after the primary proof has passed.",
    methods: "TOTP or backup code",
  },
  {
    slug: "mfa-management",
    title: "Manage MFA and backup codes",
    description: "Read MFA status, replace backup codes, or disable the authenticator.",
    methods: "Account settings",
  },
  {
    slug: "trusted-devices",
    title: "Trusted devices",
    description: "List or forget devices that have passed the mailbox check.",
    methods: "Account settings",
  },
];

export const metadata: Metadata = {
  title: "Challenges API",
  description: "Choose an identity or sign-in challenge and follow its request, verify, and completion steps.",
};

export default function ChallengesApiPage() {
  return (
    <DocsPage
      title="Challenges API"
      description="Choose one challenge to see its REST steps and copyable cURL commands."
    >
      <div className="space-y-6">
        <Callout title="The simple flow">
          <p>
            Identity-change challenges use <strong>issue → verify → apply</strong>. Sign-in challenges use <strong>issue or start → verify → complete</strong>.
            {" "}For mailbox challenges, the trusted caller receives the proof. If the account has MFA, complete the additional authenticator or backup code step before a session is issued.
          </p>
        </Callout>

        <DocSection title="Choose a challenge">
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.values(CHALLENGE_PURPOSE_DOCS).map((challenge) => (
              <Link
                className="rounded-xl border border-border bg-card p-4 transition hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                href={`/docs/api/challenges/${challenge.slug}`}
                key={challenge.slug}
              >
                <h2 className="font-semibold text-foreground">{challenge.title}</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{challenge.description}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-muted-foreground">{challenge.methods} · account belongs to this app</span>
                </div>
              </Link>
            ))}
            {authenticationChallenges.map((challenge) => (
              <Link
                className="rounded-xl border border-border bg-card p-4 transition hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                href={`/docs/api/challenges/${challenge.slug}`}
                key={challenge.slug}
              >
                <h2 className="font-semibold text-foreground">{challenge.title}</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{challenge.description}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-muted-foreground">{challenge.methods} · {challenge.scopeLabel ?? "account belongs to this app"}</span>
                </div>
              </Link>
            ))}
          </div>
        </DocSection>

        <DocSection title="Shared setup">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
            <li>Use the app credential in <code>X-API-Key</code> and its slug in <code>X-App-Id</code>.</li>
            <li>The trusted app backend receives the proof in the issue response and owns any delivery or link it builds. Postman can submit the returned proof directly.</li>
            <li>Issued email OTPs expire in five minutes and allow five attempts. Token proofs expire in 15 minutes and action tokens expire within five minutes. Issued email OTPs are stored in PostgreSQL. Complete on the same service instance that verified the proof because action tokens stay in process memory. Token proofs must also be issued and verified on the same instance.</li>
            <li>Every app-local account must verify its email before signing in. App credentials work for their own app and have no endpoint scopes.</li>
            <li>Set <code>CHALLENGE_SECRET</code> to a random secret of at least 32 characters.</li>
            <li>MFA uses <code>MFA_TOTP_ENCRYPTION_KEY</code>; passkeys also need app-specific RP IDs and exact origins in <code>MFA_PASSKEY_APPS_CONFIG</code>. The service returns SMS codes to the app backend and has no email or SMS sender.</li>
          </ul>
        </DocSection>

        <DocSection title="Try the full flow">
          <p>
            Each page has copyable cURL examples. Run the same requests in Postman with your app slug and credential. Use an authenticator app to generate TOTP codes for the MFA walkthrough.
          </p>
          <CodeBlock label="Headers used by challenge requests">{"X-App-Id: your-app-slug\nX-API-Key: your-credential-id.your-secret\nContent-Type: application/json"}</CodeBlock>
        </DocSection>

        <ApiModulePagination
          previous={{ title: "App access check", href: "/docs/api/identity/app-access" }}
          next={{ title: "Email verification", href: "/docs/api/challenges/email-verification" }}
        />
      </div>
    </DocsPage>
  );
}
