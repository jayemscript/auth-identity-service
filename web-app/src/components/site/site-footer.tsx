import Image from "next/image";
import Link from "next/link";
import { Github } from "lucide-react";

const repository = [
  { title: "README", href: "https://github.com/jayemscript/auth-identity-service/blob/main/README.md" },
  { title: "Security", href: "https://github.com/jayemscript/auth-identity-service/blob/main/SECURITY.md" },
  { title: "Contributing", href: "https://github.com/jayemscript/auth-identity-service/blob/main/CONTRIBUTING.md" },
  { title: "Changelog", href: "https://github.com/jayemscript/auth-identity-service/blob/main/CHANGELOG.md" },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-border/80 bg-card/60">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-7 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <div>
          <Link
            className="inline-flex items-center gap-2 rounded-sm text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            href="/"
          >
            <Image
              alt=""
              className="h-6 w-auto rounded-md object-contain"
              height={26}
              src="/logo.svg"
              width={48}
            />
            Auth &amp; Identity Service
          </Link>
          <p className="mt-2 max-w-md text-xs leading-5 text-muted-foreground">
            One API for authentication and identity across your apps.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-xs text-muted-foreground">
          <a
            className="inline-flex items-center gap-1.5 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            href="https://github.com/jayemscript/auth-identity-service"
            rel="noreferrer"
            target="_blank"
          >
            <Github aria-hidden="true" className="size-3.5" />
            GitHub
          </a>
          {repository.map((item) => (
            <a
              className="rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              href={item.href}
              key={item.href}
              rel="noreferrer"
              target="_blank"
            >
              {item.title}
            </a>
          ))}
        </div>
      </div>
    </footer>
  );
}
