import type { Metadata } from "next";
import Link from "next/link";

import { ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage, DocSection } from "@/components/site/docs-layout";

const utilities = [
  {
    slug: "account-info",
    title: "Account information",
    description: "Read app-local profile and sign-in contact details for an account your app already knows.",
    method: "GET",
    path: "/v1/utilities/account-info/:userId",
  },
  {
    slug: "account-lock-status",
    title: "Account lock status",
    description: "Read the temporary sign-in lock for an account your app has already identified.",
    method: "GET",
    path: "/v1/utilities/account-lock-status/:userId",
  },
  {
    slug: "email-verification-status",
    title: "Email verification status",
    description: "Check whether the app account's email verification has been applied.",
    method: "GET",
    path: "/v1/utilities/email-verification-status/:userId",
  },
] as const;

export const metadata: Metadata = {
  title: "Utilities API",
  description: "Choose a read-only utility endpoint to inspect app-local account state.",
};

export default function UtilitiesApiPage() {
  return (
    <DocsPage
      description="Choose a utility to see its authorization requirements, response examples, and copyable cURL command. These read-only endpoints do not change account data or create a session."
      title="Utilities API"
    >
      <div className="space-y-6">
        <Callout title="Shared setup">
          <p>All utilities require the active app credential selected by <code>X-App-Id</code> and <code>X-API-Key</code>. They do not require a user session or request body. Keep the app credential on your trusted backend.</p>
        </Callout>

        <DocSection title="Choose a utility">
          <div className="grid gap-3 sm:grid-cols-2">
            {utilities.map((utility) => (
              <Link
                className="scroll-mt-28 rounded-xl border border-border bg-card p-4 transition hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                href={`/docs/api/utilities/${utility.slug}`}
                id={utility.slug}
                key={utility.slug}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-primary/10 px-2 py-1 font-mono text-xs font-semibold text-primary">{utility.method}</span>
                  <code className="break-all text-xs text-muted-foreground">{utility.path}</code>
                </div>
                <h2 className="mt-3 font-semibold text-foreground">{utility.title}</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{utility.description}</p>
              </Link>
            ))}
          </div>
        </DocSection>

        <ApiModulePagination
          previous={{ title: "App access check", href: "/docs/api/identity/app-access" }}
          next={{ title: "Challenges API", href: "/docs/api/challenges" }}
        />
      </div>
    </DocsPage>
  );
}
