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
            <strong>Issue</strong> returns a proof to the caller. <strong>Verify</strong> exchanges that proof for an action token. <strong>Apply</strong>
            {" "}makes the account change. Issue and verify do not change account data.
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
          </div>
        </DocSection>

        <DocSection title="Shared setup">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
            <li>Use the app credential in <code>X-API-Key</code> and its slug in <code>X-App-Id</code>.</li>
            <li>The authenticated caller receives the proof in the issue response. The service has no SMTP, SMS, link-building, or message-delivery module. Postman can submit the returned proof directly.</li>
            <li>OTPs expire in five minutes and allow five attempts. Token proofs expire in 15 minutes; action tokens expire within five minutes. OTPs are stored in PostgreSQL. Token proofs and action tokens stay in process memory, so use one service instance while using token methods.</li>
            <li>Every app-local account must verify its email before signing in. App credentials work for their own app and have no endpoint scopes.</li>
            <li>Set <code>CHALLENGE_SECRET</code> to a random secret of at least 32 characters.</li>
          </ul>
        </DocSection>

        <DocSection title="Try the full flow">
          <p>
            Each challenge page has a copy button for all three cURL requests. Run the same requests in Postman with your app slug and credential. Copy the proof from the issue response into verify, then copy the action token into apply.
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
