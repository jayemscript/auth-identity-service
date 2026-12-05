import type { Metadata } from "next";
import Link from "next/link";

import { ApiModulePagination } from "@/components/site/api-docs";
import { CHALLENGE_PURPOSE_DOCS } from "@/components/site/challenge-purpose-doc";
import { Callout, CodeBlock, DocsPage, DocSection } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Challenges API",
  description: "Choose one identity challenge and follow its issue, verify, and apply steps.",
};

export default function ChallengesApiPage() {
  return (
    <DocsPage
      title="Challenges API"
      description="Choose one challenge to see its short, three-step REST flow and copyable cURL commands."
    >
      <div className="space-y-6">
        <Callout title="The simple flow">
          <p>
            <strong>Issue</strong> returns a proof. <strong>Verify</strong> exchanges that proof for an action token. <strong>Apply</strong>
            {" "}makes the account change. “Challenge issuance accepted” and “Challenge proof verified”
            do not mean the account has changed.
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
                  <code className="rounded bg-primary/10 px-2 py-1 text-primary">{challenge.scope}</code>
                  <span className="text-muted-foreground">{challenge.methods}</span>
                </div>
              </Link>
            ))}
          </div>
        </DocSection>

        <DocSection title="Shared setup">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
            <li>Use the registered app's scoped credential in <code>X-API-Key</code> and its slug in <code>X-App-Id</code>. The shared service key is rejected.</li>
            <li>The trusted app backend receives the proof and handles email delivery. No BFF, client app, callback receiver, or email provider is needed to try the API in Postman.</li>
            <li>OTPs expire in five minutes and allow five attempts. Token proofs expire in 15 minutes; action tokens expire within five minutes. OTPs are stored in PostgreSQL. Token proofs and action tokens stay in process memory, so run one service instance while using token methods.</li>
            <li>The S01 migration adds challenge scopes to eligible original bootstrap credentials. You do not need to rerun bootstrap just for those scopes.</li>
            <li>Policy defaults keep managed email verification and identity management off. Each challenge page lists its required policy. Set <code>CHALLENGE_SECRET</code> to a separate random secret of at least 32 characters.</li>
          </ul>
        </DocSection>

        <DocSection title="Try the full flow">
          <p>
            Each challenge page has a copy button for all three cURL requests. You can also import{" "}
            <code>postman/S01-simple-challenges.postman_collection.json</code> and use existing test apps, users, and
            credentials. Replace the sample values in cURL or Postman with your own.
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
