"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Github, Menu } from "lucide-react";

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
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

const guides = [
  { title: "Installation", href: "/docs/installation" },
  { title: "Authentication", href: "/docs/authentication" },
  { title: "App credentials", href: "/docs/app-credentials" },
  { title: "Database design", href: "/docs/database" },
  { title: "Rate limiting", href: "/docs/rate-limiting" },
  { title: "Scheduled runs", href: "/docs/scheduled-runs" },
];

const repository = [
  { title: "Repository on GitHub", href: "https://github.com/jayemscript/auth-identity-service" },
  { title: "README", href: "https://github.com/jayemscript/auth-identity-service/blob/main/README.md" },
  { title: "Security", href: "https://github.com/jayemscript/auth-identity-service/blob/main/SECURITY.md" },
  { title: "Contributing", href: "https://github.com/jayemscript/auth-identity-service/blob/main/CONTRIBUTING.md" },
];

function GuideLinks({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      {guides.map((guide) => {
        const active = pathname === guide.href;

        return (
          <NavigationMenuItem className="w-full md:w-auto" key={guide.href}>
            <NavigationMenuLink
              asChild
              active={active}
              className="w-full rounded-lg px-3 py-2 text-sm text-muted-foreground data-[active=true]:bg-primary/10 data-[active=true]:font-semibold data-[active=true]:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:w-auto"
            >
              <Link
                aria-current={active ? "page" : undefined}
                href={guide.href}
                onClick={onNavigate}
              >
                {guide.title}
              </Link>
            </NavigationMenuLink>
          </NavigationMenuItem>
        );
      })}
    </>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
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
            <GuideLinks pathname={pathname} />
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
                  <GuideLinks
                    onNavigate={() => setMenuOpen(false)}
                    pathname={pathname}
                  />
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
  );
}
