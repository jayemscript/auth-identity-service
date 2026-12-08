import type { Metadata } from "next";
import Link from "next/link";

import { ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Apps Module Internals",
  description: "Understand how registered apps own accounts and authenticate their API requests.",
};

export default function AppsInternalsPage() {
  return (
    <DocsPage
      description="The Apps module stores registered app records used by authentication and identity operations."
      title="Apps Module Internals"
    >
      <div className="space-y-10">
        <DocSection title="What this module does">
          <p>The Apps module has no client-facing HTTP controller. Its functions run inside the service when bootstrap commands create apps and app keys, or when Auth and Identity resolve the app from request headers.</p>
          <p>Apps are registered with the bootstrap command described in <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/installation">Installation and Setup</Link>. Each app owns its own accounts and uses one active key for its API requests. See <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/app-credentials">App Credentials</Link> for key rotation.</p>
        </DocSection>

        <DocSection title="Application record and response mapper">
          <p>The <code>Application</code> entity represents a registered app with an ID, case-insensitive unique slug, name, client type, status, and timestamps. A user row belongs to one application. The same email or username may therefore exist in different apps as separate accounts.</p>
          <p><code>ApplicationMapper.toResponse</code> converts an application row from snake_case database columns to the API DTO's camelCase fields.</p>
          <CodeBlock label="Application response shape">{"{\n  \"id\": \"application-id\",\n  \"slug\": \"customer-app\",\n  \"name\": \"Customer App\",\n  \"clientType\": \"web\",\n  \"status\": \"active\",\n  \"createdAt\": \"<ISO date-time>\",\n  \"updatedAt\": \"<ISO date-time>\"\n}"}</CodeBlock>
        </DocSection>

        <DocSection title="Shared behavior">
          <p>Authentication uses the app key and account's application ID to keep credentials, sessions, and account changes within one app. The service applies the same session defaults to every app: 15-minute access tokens, a 7-day idle limit, a 30-day hard lifetime, at most three active sessions, and IP binding off.</p>
          <p>Email verification is required for every account before a session can be issued. App keys have no per-operation scope list; each key authenticates requests for its registered app.</p>
        </DocSection>

        <DocSection title="Bootstrap and security settings">
          <p>Use <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/installation">Installation and Setup</Link> to bootstrap apps and local accounts. App names, slugs, and the service-wide account behavior are established at setup time. IP and email-domain security controls remain deployment-level settings.</p>
          <Callout title="App ownership is the account boundary">
            <p>Registering the same person in two apps creates two independent identities. Password changes, email and username changes, deletion, recovery, and session revocation affect only the account's owning app.</p>
          </Callout>
        </DocSection>

        <ApiModulePagination
          previous={{ title: "Database and ERD Design", href: "/docs/database" }}
          next={{ title: "API Reference", href: "/docs/api" }}
        />
      </div>
    </DocsPage>
  );
}
