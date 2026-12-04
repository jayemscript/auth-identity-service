import type { Metadata } from "next";

import { Callout, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Packages Used",
  description: "The main packages used by the Auth and Identity Service and its documentation site.",
};

const packageGroups = [
  {
    title: "Authentication service",
    packages: [
      ["NestJS", "^11.0.1", "Modular API server and dependency injection."],
      ["Better Auth", "1.7.28", "Identity and account authentication."],
      ["TypeORM", "^1.0.0", "PostgreSQL access and database migrations."],
      ["pg", "^8.21.0", "PostgreSQL driver."],
      ["@nestjs/jwt", "^11.0.2", "JWT signing and verification."],
      ["argon2 / bcrypt", "0.45.1 / ^6.0.0", "Password hashing."],
      ["@nestjs/schedule", "^6.1.3", "Scheduled cleanup jobs."],
      ["redis", "^6.0.0", "Optional shared rate-limit counters."],
    ],
  },
  {
    title: "Documentation website",
    packages: [
      ["Next.js", "16.1.6", "Static documentation site and App Router."],
      ["React / React DOM", "19.2.3", "UI rendering."],
      ["Tailwind CSS", "^4", "Styles and responsive layouts."],
      ["shadcn CLI", "^4.13.0", "Local UI component setup."],
      ["Radix UI", "^1.4.3", "Accessible primitives used by the components."],
      ["lucide-react", "^0.543.0", "Icons."],
    ],
  },
  {
    title: "Development and testing",
    packages: [
      ["TypeScript", "^5.7.3 (service), ^5 (web app)", "Typed application code."],
      ["Jest", "^30.0.0", "Service unit and end-to-end tests."],
      ["ts-jest", "^29.2.5", "TypeScript support for Jest."],
      ["pnpm", "10.33.2", "Package manager declared by the web app."],
    ],
  },
];

export default function PackagesPage() {
  return (
    <DocsPage
      description="The main packages behind the API service and its documentation website."
      title="Packages Used"
    >
      <div className="space-y-6">
        <p className="text-sm leading-6 text-muted-foreground">
          This is a short list of the main direct dependencies, not every package in the project. The service targets Node.js 22 LTS and stores data in PostgreSQL.
        </p>

        <div className="grid gap-6 lg:grid-cols-2">
          {packageGroups.map((group) => (
            <section className="rounded-xl border border-border bg-card p-4 sm:p-5" key={group.title}>
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                {group.title}
              </h2>
              <dl className="mt-4 divide-y divide-border">
                {group.packages.map(([name, version, purpose]) => (
                  <div className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(8rem,0.8fr)_minmax(0,1.2fr)] sm:gap-4" key={name}>
                    <dt>
                      <span className="block font-mono text-xs font-semibold text-foreground">{name}</span>
                      <span className="mt-1 block font-mono text-[0.68rem] text-muted-foreground">{version}</span>
                    </dt>
                    <dd className="text-sm leading-6 text-muted-foreground">{purpose}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <Callout title="Check the package manifests for the full lists">
          <p>
            Versions shown here are the declared package ranges. The lockfiles record exact resolutions. See{" "}
            <a className="font-medium text-foreground underline decoration-primary/60 underline-offset-4 hover:text-primary" href="https://github.com/jayemscript/auth-identity-service/blob/main/package.json" rel="noreferrer" target="_blank">the service manifest</a>{" "}
            and{" "}
            <a className="font-medium text-foreground underline decoration-primary/60 underline-offset-4 hover:text-primary" href="https://github.com/jayemscript/auth-identity-service/blob/main/web-app/package.json" rel="noreferrer" target="_blank">the web app manifest</a>.
          </p>
        </Callout>
      </div>
    </DocsPage>
  );
}
