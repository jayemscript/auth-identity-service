import Link from "next/link";

import { CopyCurlButton } from "@/components/site/copy-curl-button";

export interface ApiEndpointProps {
  id: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  title: string;
  summary: string;
  authorization: string;
  request: string;
  responseStatus: number;
  response: string;
  errors: string[];
  rateLimit?: string;
  curl?: string;
}

export function ApiEndpoint({
  id,
  method,
  path,
  title,
  summary,
  authorization,
  request,
  responseStatus,
  response,
  errors,
  rateLimit = "Shared default applies. See the API Reference overview.",
  curl,
}: ApiEndpointProps) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="scroll-mt-28 rounded-2xl border border-border bg-card p-4 sm:p-6"
      id={id}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-primary/10 px-2 py-1 font-mono text-xs font-semibold text-primary">
          {method}
        </span>
        <code className="break-all text-xs text-foreground sm:text-sm">{path}</code>
      </div>
      <h2 className="mt-3 text-lg font-semibold tracking-tight text-foreground sm:text-xl" id={`${id}-title`}>
        {title}
      </h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{summary}</p>
      <dl className="mt-4 grid gap-3 rounded-xl border border-border bg-background p-3 text-sm sm:grid-cols-2 sm:p-4">
        <div>
          <dt className="font-semibold text-foreground">Authorization</dt>
          <dd className="mt-1 leading-6 text-muted-foreground">{authorization}</dd>
        </div>
        <div>
          <dt className="font-semibold text-foreground">Rate limit</dt>
          <dd className="mt-1 leading-6 text-muted-foreground">{rateLimit}</dd>
        </div>
      </dl>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">Request</h3>
          <pre className="mt-2 max-w-full overflow-x-auto rounded-lg border border-border bg-background p-3 text-xs leading-6 text-muted-foreground sm:text-sm">
            <code>{request}</code>
          </pre>
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">Success · {responseStatus}</h3>
          <pre className="mt-2 max-w-full overflow-x-auto rounded-lg border border-border bg-background p-3 text-xs leading-6 text-muted-foreground sm:text-sm">
            <code>{response}</code>
          </pre>
        </div>
      </div>
      <div className="mt-4 text-sm leading-6 text-muted-foreground">
        <span className="font-semibold text-foreground">Possible errors</span>
        <ul className="mt-1 list-inside list-disc">
          {errors.map((error) => <li key={error}>{error}</li>)}
        </ul>
      </div>
      {curl ? (
        <div className="mt-5 min-w-0 overflow-hidden rounded-xl border border-border bg-[#171512]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-3 py-2 sm:px-4">
            <p className="text-[0.68rem] font-medium uppercase tracking-[0.14em] text-white/55">
              cURL · Bash and Git Bash
            </p>
            <CopyCurlButton command={curl} />
          </div>
          <pre
            aria-label={`cURL example for ${title}`}
            className="max-w-full overflow-x-auto p-3 text-xs leading-6 text-[#f4e9cf] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:p-4 sm:text-sm"
            tabIndex={0}
          >
            <code>{curl}</code>
          </pre>
        </div>
      ) : null}
    </section>
  );
}

export function ApiModulePagination({
  previous,
  next,
}: {
  previous?: { title: string; href: string };
  next?: { title: string; href: string };
}) {
  return (
    <nav aria-label="API reference pages" className="grid gap-3 border-t border-border pt-6 sm:grid-cols-2">
      {previous ? (
        <Link className="rounded-xl border border-border bg-card p-4 transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={previous.href}>
          <span className="block text-xs text-muted-foreground">Previous</span>
          <span className="mt-1 block text-sm font-semibold text-foreground">{previous.title}</span>
        </Link>
      ) : <span />}
      {next ? (
        <Link className="rounded-xl border border-border bg-card p-4 text-left transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-right" href={next.href}>
          <span className="block text-xs text-muted-foreground">Next</span>
          <span className="mt-1 block text-sm font-semibold text-foreground">{next.title}</span>
        </Link>
      ) : <span />}
    </nav>
  );
}
