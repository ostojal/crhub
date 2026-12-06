"use client";

import { LinkPending } from "@/components/link-pending";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { NavLink } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

// Najduži link koji je početak putanje je aktivan — tako /kampanje/nalozi
// označava "Email nalozi", a ne i "Kampanje"
export function activeHref(pathname: string, links: NavLink[]): string | null {
  let best: string | null = null;
  for (const link of links) {
    const matches =
      pathname === link.href || pathname.startsWith(`${link.href}/`);
    if (matches && (!best || link.href.length > best.length)) best = link.href;
  }
  return best;
}

export function MainNav({ links }: { links: NavLink[] }) {
  const pathname = usePathname();
  const active = activeHref(pathname, links);
  const mainLinks = links.filter((link) => !link.group);
  const settingsLinks = links.filter((link) => link.group === "settings");
  const settingsActive = settingsLinks.some((link) => link.href === active);

  return (
    <div className="hidden items-center gap-1 sm:flex">
      {mainLinks.map((link) => {
        const isActive = link.href === active;
        return (
          <Button
            key={link.href}
            variant="ghost"
            size="sm"
            asChild
            className={cn(isActive && "bg-accent text-accent-foreground")}
          >
            <Link
              href={link.href}
              aria-current={isActive ? "page" : undefined}
              title={link.description}
            >
              {link.label}
              <LinkPending />
            </Link>
          </Button>
        );
      })}

      {settingsLinks.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                settingsActive && "bg-accent text-accent-foreground",
              )}
            >
              Podešavanja
              <ChevronDownIcon data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            {settingsLinks.map((link) => (
              <DropdownMenuItem key={link.href} asChild>
                <Link
                  href={link.href}
                  aria-current={link.href === active ? "page" : undefined}
                  className="flex flex-col items-start gap-0.5"
                >
                  <span className="flex items-center">
                    {link.label}
                    <LinkPending />
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {link.description}
                  </span>
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
