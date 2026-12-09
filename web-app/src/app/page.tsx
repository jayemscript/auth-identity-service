import Link from "next/link";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  CircleHelp,
  Database,
  Fingerprint,
  Gauge,
  Layers3,
  Package,
  ShieldCheck,
} from "lucide-react";

import { Button } from "@/components/ui/button";

const guides = [
  {
    index: "01",
    title: "Installation and Setup",
    description: "Clone the service, configure PostgreSQL, migrate the schema, and seed your first app.",
    href: "/docs/installation",
    icon: ArrowDownRight,
  },
  {
    index: "02",
    title: "Authentication and Guards",
    description: "See how app credentials, scopes, and user access tokens protect each request.",
    href: "/docs/authentication",
    icon: ShieldCheck,
  },
  {
    index: "03",
    title: "Issuing Credentials for Apps",
    description: "Create, store, scope, and revoke credentials for your consuming backends.",
    href: "/docs/app-credentials",
    icon: Fingerprint,
  },
  {
    index: "04",
    title: "Database and ERD Design",
    description: "Understand how identities, app grants, sessions, credentials, and policies connect.",
    href: "/docs/database",
    icon: Database,
  },
  {
    index: "05",
    title: "Rate Limiting",
    description: "Learn the service-wide request limits and when an app credential can adjust them.",
    href: "/docs/rate-limiting",
    icon: Gauge,
  },
  {
    index: "06",
    title: "Scheduled Runs",
    description: "See which records the service cleans up and when each job runs.",
    href: "/docs/scheduled-runs",
    icon: CalendarClock,
  },
  {
    index: "07",
    title: "API Reference",
    description: "Test Auth and Identity endpoints directly with cURL or Postman.",
    href: "/docs/api",
    icon: BookOpen,
  },
  {
    index: "08",
    title: "Utilities API",
    description: "Check an account's temporary sign-in lock or email verification state.",
    href: "/docs/api/utilities",
    icon: Activity,
  },
  {
    index: "09",
    title: "Apps Module Internals",
    description: "Understand app registration records and policy resolution inside the service.",
    href: "/docs/internals/apps",
    icon: Layers3,
  },
  {
    index: "10",
    title: "FAQ",
    description: "Get quick answers about supported apps, hosting, headless use, and app ownership.",
    href: "/docs/faq",
    icon: CircleHelp,
  },
  {
    index: "11",
    title: "Packages Used",
    description: "See the main backend, database, web, and development packages in this project.",
    href: "/docs/packages",
    icon: Package,
  },
];

const introduction =
  "One API for authentication and identity across your apps. This headless service manages users, sign-in, sessions, and app access, using PostgreSQL for storage and TypeORM for data access. Bring your own frontend and keep business roles and permissions in each app.";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-16 pt-7 sm:px-6 sm:pb-24 sm:pt-12 lg:px-8">
      <section className="relative isolate overflow-hidden rounded-[1.75rem] border border-secondary/20 bg-secondary px-6 py-10 text-secondary-foreground shadow-xl shadow-secondary/10 sm:px-10 sm:py-14 lg:px-14 lg:py-16">
        <div aria-hidden="true" className="absolute -right-24 -top-32 -z-10 size-96 rounded-full border border-primary/20" />
        <div aria-hidden="true" className="absolute -right-8 -top-16 -z-10 size-64 rounded-full border border-primary/25" />
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(16rem,0.85fr)] lg:gap-16">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-primary">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
              Identity infrastructure for your apps
            </div>
            <h1 className="mt-6 max-w-2xl text-4xl font-semibold leading-[1.06] tracking-tight sm:text-6xl lg:text-7xl">
              Identity, <span className="text-primary">one API.</span>
            </h1>
            <p className="mt-6 max-w-2xl text-sm leading-7 text-secondary-foreground/75 sm:text-base sm:leading-8">
              {introduction}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild className="h-11 rounded-full px-5 font-semibold" size="lg">
                <Link href="/docs/installation">
                  Get started <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
              <Button
                asChild
                className="h-11 rounded-full border-white/20 bg-transparent px-5 text-secondary-foreground hover:bg-white/10 hover:text-secondary-foreground"
                size="lg"
                variant="outline"
              >
                <a href="https://github.com/jayemscript/auth-identity-service" rel="noreferrer" target="_blank">
                  Explore the repository <ArrowUpRight aria-hidden="true" />
                </a>
              </Button>
            </div>
            <div className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-xs text-secondary-foreground/55">
              <span className="inline-flex items-center gap-1.5"><Database aria-hidden="true" className="size-3.5" /> PostgreSQL</span>
              <span className="inline-flex items-center gap-1.5"><Layers3 aria-hidden="true" className="size-3.5" /> TypeORM</span>
              <span className="inline-flex items-center gap-1.5"><ShieldCheck aria-hidden="true" className="size-3.5" /> App-scoped access</span>
            </div>
          </div>

          <div aria-label="One identity connected to multiple apps" className="mx-auto w-full max-w-sm" role="img">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 shadow-2xl shadow-black/20 backdrop-blur-sm sm:p-5">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div>
                  <p className="text-[0.65rem] uppercase tracking-[0.16em] text-primary">One identity</p>
                  <p className="mt-1 text-sm font-medium">Shared foundation</p>
                </div>
                <span className="flex size-10 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 font-mono text-sm font-semibold text-primary">ID</span>
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-4 pt-4">
                <div className="flex flex-col justify-center gap-3">
                  <span className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs">Users</span>
                  <span className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs">Sessions</span>
                  <span className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs">App access</span>
                </div>
                <div className="flex flex-col justify-center gap-4 text-primary/70">
                  <ArrowRight aria-hidden="true" className="size-4" />
                  <ArrowRight aria-hidden="true" className="size-4" />
                  <ArrowRight aria-hidden="true" className="size-4" />
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-white/10 pt-4">
                <span className="rounded-lg bg-primary/10 px-3 py-2 text-center text-[0.7rem] font-medium text-primary">Web app</span>
                <span className="rounded-lg bg-primary/10 px-3 py-2 text-center text-[0.7rem] font-medium text-primary">Mobile app</span>
                <span className="rounded-lg bg-primary/10 px-3 py-2 text-center text-[0.7rem] font-medium text-primary">BFF</span>
                <span className="rounded-lg bg-primary/10 px-3 py-2 text-center text-[0.7rem] font-medium text-primary">More apps</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="guides-title" className="mx-auto mt-14 max-w-6xl sm:mt-20">
        <div className="mb-6 flex flex-col justify-between gap-3 sm:mb-8 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Start here</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl" id="guides-title">Build on the identity layer</h2>
          </div>
          <p className="max-w-md text-sm leading-6 text-muted-foreground">Browse setup guides, direct API references, and internal module notes.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {guides.map((guide) => {
            const Icon = guide.icon;

            return (
              <Link
                className="group rounded-2xl border border-border bg-card p-5 transition duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg hover:shadow-secondary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-6"
                href={guide.href}
                key={guide.href}
              >
                <div className="flex items-start justify-between gap-4">
                  <span className="font-mono text-xs text-muted-foreground/70">{guide.index}</span>
                  <Icon aria-hidden="true" className="size-4 text-primary transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </div>
                <h3 className="mt-5 text-base font-semibold tracking-tight sm:text-lg">{guide.title}</h3>
                <p className="mt-2 max-w-lg text-sm leading-6 text-muted-foreground">{guide.description}</p>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mx-auto mt-10 flex max-w-6xl flex-col gap-3 rounded-2xl border border-border bg-card/70 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <p className="text-sm text-muted-foreground"><span className="font-semibold text-foreground">You own the experience.</span> Build your UI and app-specific authorization around this service.</p>
        <Link className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-foreground underline decoration-primary/60 underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href="/docs/authentication">
          Understand the request headers <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </section>
    </main>
  );
}
