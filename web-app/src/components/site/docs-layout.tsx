import Link from "next/link";

const guides = [
  { title: "Installation and Setup", href: "/docs/installation" },
  { title: "Authentication and Guards", href: "/docs/authentication" },
  { title: "Issuing Credentials for Apps", href: "/docs/app-credentials" },
  { title: "Database and ERD Design", href: "/docs/database" },
  { title: "Rate Limiting", href: "/docs/rate-limiting" },
  { title: "Scheduled Runs", href: "/docs/scheduled-runs" },
  { title: "FAQ", href: "/docs/faq" },
  { title: "Packages Used", href: "/docs/packages" },
  { title: "API Reference", href: "/docs/api" },
  { title: "Apps Module Internals", href: "/docs/internals/apps" },
];

export function DocsPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-16 pt-8 sm:px-6 sm:pt-10 lg:px-8">
      <nav aria-label="Breadcrumb" className="mb-5 text-xs text-muted-foreground">
        <Link className="rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/">
          Docs home
        </Link>
        <span aria-hidden="true" className="px-2 text-primary">/</span>
        <span aria-current="page" className="text-foreground">{title}</span>
      </nav>
      <div className="max-w-4xl border-b border-border pb-6 sm:pb-7">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
          Auth &amp; Identity / Guide
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
          {title}
        </h1>
        <p className="mt-4 max-w-3xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
          {description}
        </p>
      </div>
      <article className="docs-content mt-6 min-w-0 w-full sm:mt-8">{children}</article>
      <nav aria-label="Other guides" className="mt-10 border-t border-border pt-6">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          More documentation
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {guides.map((guide) => (
            <Link
              className="rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium transition hover:border-primary/50 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              href={guide.href}
              key={guide.href}
            >
              {guide.title}
            </Link>
          ))}
        </div>
      </nav>
    </main>
  );
}

export function DocSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="scroll-mt-28">
      <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
        {title}
      </h2>
      <div className="mt-2 space-y-3 text-sm leading-7 text-muted-foreground sm:text-base">
        {children}
      </div>
    </section>
  );
}

export function CodeBlock({
  label,
  children,
}: {
  label: string;
  children: string;
}) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-[#171512] shadow-sm">
      <div className="border-b border-white/10 px-4 py-2 text-[0.68rem] font-medium uppercase tracking-[0.14em] text-white/55">
        {label}
      </div>
      <pre
        aria-label={label}
        className="max-w-full overflow-x-auto p-4 text-xs leading-6 text-[#f4e9cf] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:p-5 sm:text-sm"
        tabIndex={0}
      >
        <code>{children}</code>
      </pre>
    </div>
  );
}

export function Callout({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <aside className="rounded-xl border border-primary/30 bg-primary/5 p-4 sm:p-5">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <div className="mt-1 text-sm leading-6 text-muted-foreground">{children}</div>
    </aside>
  );
}
