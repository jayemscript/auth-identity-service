"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronDown, Github, Menu } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuContent,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

const guideLinks = [
  { title: "Installation", href: "/docs/installation" },
  { title: "Authentication", href: "/docs/authentication" },
  { title: "App credentials", href: "/docs/app-credentials" },
  { title: "Database design", href: "/docs/database" },
  { title: "Rate limiting", href: "/docs/rate-limiting" },
  { title: "Scheduled runs", href: "/docs/scheduled-runs" },
  { title: "FAQ", href: "/docs/faq" },
  { title: "Packages used", href: "/docs/packages" },
];

const apiLinks = [
  { title: "Overview and testing", href: "/docs/api" },
  { title: "Auth", href: "/docs/api/auth" },
  { title: "Auth sessions", href: "/docs/api/auth/sessions" },
  { title: "Identity", href: "/docs/api/identity" },
  { title: "App access", href: "/docs/api/identity/app-access" },
  { title: "Utilities", href: "/docs/api/utilities" },
  { title: "Challenges", href: "/docs/api/challenges" },
  { title: "MFA", href: "/docs/api/challenges/totp-enrollment" },
];

const internalLinks = [
  { title: "Apps module", href: "/docs/internals/apps" },
];

const navigationGroups = [
  { title: "Guides", links: guideLinks },
  { title: "API Reference", links: apiLinks },
  { title: "Internal Modules", links: internalLinks },
];

const repository = [
  { title: "Repository on GitHub", href: "https://github.com/jayemscript/auth-identity-service" },
  { title: "README", href: "https://github.com/jayemscript/auth-identity-service/blob/main/README.md" },
  { title: "Security", href: "https://github.com/jayemscript/auth-identity-service/blob/main/SECURITY.md" },
  { title: "Contributing", href: "https://github.com/jayemscript/auth-identity-service/blob/main/CONTRIBUTING.md" },
  { title: "Changelog", href: "https://github.com/jayemscript/auth-identity-service/blob/main/CHANGELOG.md" },
];

function isActivePath(pathname: string, href: string) {
  return pathname === href;
}

function DesktopGroup({
  title,
  links,
  pathname,
}: {
  title: string;
  links: { title: string; href: string }[];
  pathname: string;
}) {
  const active = links.some((link) => isActivePath(pathname, link.href));

  return (
    <NavigationMenuItem>
      <NavigationMenuTrigger
        className={`rounded-lg bg-transparent px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent ${active ? "bg-primary/10 font-semibold text-foreground" : ""}`}
      >
        {title}
      </NavigationMenuTrigger>
      <NavigationMenuContent className="right-0 left-auto min-w-56 rounded-xl border border-border bg-card p-2 shadow-xl">
        <ul className="grid gap-1">
          {links.map((link) => {
            const isActive = isActivePath(pathname, link.href);

            return (
              <li key={link.href}>
                <NavigationMenuLink
                  active={isActive}
                  asChild
                  className="rounded-lg px-3 py-2 text-sm text-muted-foreground data-[active=true]:bg-primary/10 data-[active=true]:font-semibold data-[active=true]:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Link aria-current={isActive ? "page" : undefined} href={link.href}>
                    {link.title}
                  </Link>
                </NavigationMenuLink>
              </li>
            );
          })}
        </ul>
      </NavigationMenuContent>
    </NavigationMenuItem>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <>
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/90 backdrop-blur-xl">
      <div className="mx-auto flex h-[4.5rem] w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          aria-label="Auth and Identity Service home"
          className="flex min-w-0 items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          href="/"
        >
          <Image
            alt=""
            className="h-8 w-auto shrink-0 rounded-md object-contain"
            height={35}
            src="/logo.svg"
            width={64}
          />
          <span className="truncate text-sm font-semibold tracking-tight sm:text-base">
            Auth &amp; Identity
          </span>
          <span className="hidden border-l border-border pl-3 text-xs text-muted-foreground sm:block">
            Documentation
          </span>
        </Link>

        <NavigationMenu
          className="hidden max-w-none flex-none md:flex"
          viewport={false}
        >
          <NavigationMenuList className="gap-1">
            {navigationGroups.map((group) => (
              <DesktopGroup
                key={group.title}
                links={group.links}
                pathname={pathname}
                title={group.title}
              />
            ))}
            <NavigationMenuItem>
              <NavigationMenuTrigger className="rounded-lg bg-transparent px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent">
                Project
              </NavigationMenuTrigger>
              <NavigationMenuContent className="right-0 left-auto min-w-56 rounded-xl border border-border bg-card p-2 shadow-xl">
                <ul className="grid gap-1">
                  {repository.map((item) => (
                    <li key={item.href}>
                      <NavigationMenuLink asChild>
                        <a
                          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          href={item.href}
                          rel="noreferrer"
                          target="_blank"
                        >
                          {item.title === "Repository on GitHub" && (
                            <Github aria-hidden="true" className="size-4" />
                          )}
                          {item.title}
                        </a>
                      </NavigationMenuLink>
                    </li>
                  ))}
                </ul>
              </NavigationMenuContent>
            </NavigationMenuItem>
          </NavigationMenuList>
        </NavigationMenu>

        <Sheet onOpenChange={setMenuOpen} open={menuOpen}>
          <SheetTrigger asChild>
            <Button
              aria-label="Open site navigation"
              className="md:hidden"
              size="icon"
              variant="outline"
            >
              <Menu aria-hidden="true" />
            </Button>
          </SheetTrigger>
          <SheetContent className="w-[min(88vw,22rem)] gap-0" side="right">
            <SheetHeader className="border-b border-border px-6 py-5 text-left">
              <SheetTitle className="text-base">Explore the docs</SheetTitle>
            </SheetHeader>
            <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-5">
              <NavigationMenu
                className="w-full max-w-none flex-none flex-col items-stretch"
                orientation="vertical"
                viewport={false}
              >
                <NavigationMenuList className="w-full flex-col items-stretch gap-1">
                  {navigationGroups.map((group) => {
                    const activeGroup = group.links.some((link) =>
                      isActivePath(pathname, link.href),
                    );

                    return (
                      <NavigationMenuItem className="w-full" key={group.title}>
                        <Collapsible defaultOpen={activeGroup}>
                          <CollapsibleTrigger asChild>
                            <button
                              className={`flex w-full items-center justify-between rounded-lg px-3 py-3 text-left text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeGroup ? "bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
                              type="button"
                            >
                              {group.title}
                              <ChevronDown aria-hidden="true" className="size-4" />
                            </button>
                          </CollapsibleTrigger>
                          <CollapsibleContent>
                            <ul className="grid gap-1 pb-2 pl-3 pt-1">
                              {group.links.map((link) => {
                                const isActive = isActivePath(pathname, link.href);

                                return (
                                  <li key={link.href}>
                                    <NavigationMenuLink
                                      active={isActive}
                                      asChild
                                      className="w-full rounded-lg px-3 py-2 text-sm text-muted-foreground data-[active=true]:bg-primary/10 data-[active=true]:font-semibold data-[active=true]:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                      <Link
                                        aria-current={isActive ? "page" : undefined}
                                        href={link.href}
                                        onClick={() => setMenuOpen(false)}
                                      >
                                        {link.title}
                                      </Link>
                                    </NavigationMenuLink>
                                  </li>
                                );
                              })}
                            </ul>
                          </CollapsibleContent>
                        </Collapsible>
                      </NavigationMenuItem>
                    );
                  })}
                </NavigationMenuList>
              </NavigationMenu>
              <div className="border-t border-border pt-4">
                <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Project
                </p>
                <ul className="grid gap-1">
                  {repository.map((item) => (
                    <li key={item.href}>
                      <a
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        href={item.href}
                        onClick={() => setMenuOpen(false)}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {item.title === "Repository on GitHub" && (
                          <Github aria-hidden="true" className="size-4" />
                        )}
                        {item.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
      <aside aria-label="Early development notice" className="border-b border-amber-600/20 bg-amber-500/10">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-3 sm:px-6 lg:px-8">
          <span className="w-fit shrink-0 rounded-full border border-amber-600/25 bg-amber-500/10 px-2 py-1 text-[0.65rem] font-bold uppercase tracking-[0.12em] text-amber-900 dark:text-amber-200">
            Early development
          </span>
          <span aria-label="Service version 1.0.11" className="w-fit shrink-0 rounded-full border border-border bg-background/70 px-2 py-1 font-mono text-[0.65rem] text-muted-foreground">
            v1.0.11
          </span>
          <p className="text-xs leading-5 text-muted-foreground">
            Expect issues, errors, bugs, and security vulnerabilities.
          </p>
          <a
            className="w-fit shrink-0 rounded-sm text-xs font-semibold text-foreground underline decoration-primary/60 underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:ml-auto"
            href="https://github.com/jayemscript/auth-identity-service/issues"
            rel="noreferrer"
            target="_blank"
          >
            Submit an issue
          </a>
        </div>
      </aside>
    </>
  );
}
