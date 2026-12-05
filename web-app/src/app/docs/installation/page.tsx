import type { Metadata } from "next";
import Link from "next/link";

import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Installation and Setup",
  description: "Clone, configure, migrate, and bootstrap the Auth and Identity Service.",
};

export default function InstallationPage() {
  return (
    <DocsPage
      description="Get the service running locally, prepare its database, and register the first app that can use it."
      title="Installation and Setup"
    >
      <div className="space-y-10">
        <DocSection title="Requirements">
          <p>Use Git, PostgreSQL 16 or newer, Node.js 22 LTS, and pnpm 10. GNU Make is optional: use it for the Make commands below, or run the equivalent Node commands. These are the project setup versions. Newer release lines are available, so check the official version pages when choosing a runtime.</p>
          <p>
            <a className="font-medium text-foreground underline decoration-primary/60 underline-offset-4" href="https://nodejs.org/en/about/previous-releases" rel="noreferrer" target="_blank">Node.js release schedule</a>
            <span className="px-2 text-border">·</span>
            <a className="font-medium text-foreground underline decoration-primary/60 underline-offset-4" href="https://pnpm.io/installation" rel="noreferrer" target="_blank">pnpm installation and compatibility</a>
          </p>
        </DocSection>

        <DocSection title="1. Clone the service">
          <p>Open a terminal and clone the repository.</p>
          <CodeBlock label="Terminal">{"git clone https://github.com/jayemscript/auth-identity-service.git\ncd auth-identity-service"}</CodeBlock>
        </DocSection>

        <DocSection title="2. Install dependencies">
          <p>Install the service dependencies from the repository root.</p>
          <CodeBlock label="Terminal">{"pnpm install"}</CodeBlock>
        </DocSection>

        <DocSection title="3. Configure the environment and database">
          <p>Copy the example environment file, create a PostgreSQL database, and set the connection and secret values before running the service.</p>
          <CodeBlock label="Terminal">{"cp .env.example .env"}</CodeBlock>
          <p>In PowerShell, use <code>Copy-Item .env.example .env</code>, then update the copied file for your database and secrets.</p>
          <CodeBlock label=".env">{`# Application
PORT=7000
NODE_ENV=development
BETTER_AUTH_URL=http://localhost:7000
RATE_LIMITER=false
SCHEDULER_ENABLED=true

# PostgreSQL
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASS=change-me
DB_NAME=auth_db
DB_SSL=false

# Use a different random secret for each setting
BETTER_AUTH_SECRET=replace-with-a-random-secret-of-at-least-32-characters
JWT_SECRET=replace-with-a-different-random-secret
API_KEY=replace-with-a-separate-service-api-key
LOGIN_SUBJECT_HMAC_SECRET=replace-with-a-separate-random-secret
CHALLENGE_SECRET=replace-with-a-separate-random-secret-of-at-least-32-characters
# Optional shared rate-limit counters; the service uses process memory without Redis
REDIS_URL=redis://localhost:6379
REDIS_PASSWORD=
`}</CodeBlock>
          <Callout title="Keep the service credentials on trusted servers">
            <p>App credentials and environment secrets belong in a private backend or BFF configuration. Do not expose them in browser code.</p>
          </Callout>
        </DocSection>

        <DocSection title="4. Run database migrations">
          <p>With PostgreSQL running and `.env` configured, create the service tables from the migration chain.</p>
          <CodeBlock label="With GNU Make">{"make run_migration"}</CodeBlock>
          <CodeBlock label="With Node.js">{"node -r ts-node/register -r tsconfig-paths/register ./node_modules/typeorm/cli.js migration:run -d src/database/data-source.ts"}</CodeBlock>
        </DocSection>

        <DocSection title="5. Bootstrap apps and users">
          <p>Review the JSON examples under `docs/examples`, then run the commands from the repository root in this order. Choose the GNU Make or Node.js commands.</p>
          <CodeBlock label="With GNU Make">{"make bootstrap_apps SEED_FILE=docs/examples/bootstrap.apps.example.json\nmake bootstrap_apps_policies SEED_FILE=docs/examples/bootstrap.apps-policies.example.json\nmake bootstrap_users SEED_FILE=docs/examples/bootstrap.users.example.json"}</CodeBlock>
          <CodeBlock label="With Node.js">{"node -r ts-node/register -r tsconfig-paths/register src/modules/system/commands/bootstrap.ts apps docs/examples/bootstrap.apps.example.json\nnode -r ts-node/register -r tsconfig-paths/register src/modules/system/commands/bootstrap.ts policies docs/examples/bootstrap.apps-policies.example.json\nnode -r ts-node/register -r tsconfig-paths/register src/modules/system/commands/bootstrap.ts users docs/examples/bootstrap.users.example.json"}</CodeBlock>
          <p>App registration must happen before its policies and user grants. The user seed is optional for starting the service. Put each user’s password in the `password` field of a private local seed file. Keep real passwords out of committed examples.</p>
          <p>The service reports ready only after the database contains at least one active registered app. Seed users when you need accounts for sign-in.</p>
        </DocSection>

        <Callout title="Next, connect a trusted backend">
          <p>See <Link className="font-medium text-foreground underline decoration-primary/60 underline-offset-4" href="/docs/authentication">Authentication and Guards</Link> for app headers, credential scopes, and a BFF request example.</p>
        </Callout>
      </div>
    </DocsPage>
  );
}
