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
            {" "}The trusted caller receives the proof; only apply or complete makes the requested change or creates a session.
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
                  <span className="text-muted-foreground">{challenge.methods} · account belongs to this app</span>
                </div>
              </Link>
            ))}
          </div>
        </DocSection>

        <DocSection title="Shared setup">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
            <li>Use the app credential in <code>X-API-Key</code> and its slug in <code>X-App-Id</code>.</li>
            <li>The trusted app backend receives the proof in the issue response and owns any delivery or link it builds. Postman can submit the returned proof directly.</li>
            <li>OTPs expire in five minutes and allow five attempts. Token proofs expire in 15 minutes; action tokens expire within five minutes. OTPs are stored in PostgreSQL. Complete on the same service instance that verified the proof because action tokens stay in process memory. Token proofs must also be issued and verified on the same instance.</li>
            <li>Every app-local account must verify its email before signing in. App credentials work for their own app and have no endpoint scopes.</li>
            <li>Set <code>CHALLENGE_SECRET</code> to a random secret of at least 32 characters.</li>
          </ul>
        </DocSection>

        <DocSection title="Try the full flow">
          <p>
            Each page has copyable cURL examples for its own steps. Run the same requests in Postman with your app slug and credential. Copy the proof from the issue or start response into verify, then copy the action token into apply or complete.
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
