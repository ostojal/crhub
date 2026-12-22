"use client";

import { LinkPending } from "@/components/link-pending";
import { activeHref } from "@/components/main-nav";
import { NavIcon } from "@/components/nav-icon";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { NavLink } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { MenuIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const ITEM =
  "flex h-15 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] leading-none font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

// Navigacija na telefonu i tabletu: najčešće stranice stalno pod palcem, a sve
// ostale u jednom dodiru na "Meni"
export function BottomNav({ links }: { links: NavLink[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const active = activeHref(pathname, links);
  const bottomLinks = links.filter((link) => link.bottom);
  const inMenu = !!active && !bottomLinks.some((link) => link.href === active);

  const group = (title: string | null, items: NavLink[]) =>
    items.length > 0 && (
      <div>
        {title && (
          <p className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
            {title}
          </p>
        )}
        <ul className="grid grid-cols-1 gap-1 min-[420px]:grid-cols-2">
          {items.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                onClick={() => setOpen(false)}
                aria-current={link.href === active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                  link.href === active && "bg-accent",
                )}
              >
                <NavIcon
                  name={link.icon}
                  className="size-5 shrink-0 text-muted-foreground"
                />
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <nav
      data-bottom-nav
      aria-label="Stranice"
      className="fixed inset-x-0 bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)] nav:hidden"
    >
      <div className="mx-auto flex max-w-lg">
        {bottomLinks.map((link) => {
          const isActive = link.href === active;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                ITEM,
                isActive
                  ? "text-primary dark:text-foreground"
                  : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-7 items-center rounded-full px-4",
                  isActive && "bg-primary/10 dark:bg-accent",
                )}
              >
                <NavIcon name={link.icon} className="size-5" />
              </span>
              <span className="flex max-w-full items-center truncate px-1">
                {link.label.replace("Moji kontakti", "Kontakti")}
                <LinkPending />
              </span>
            </Link>
          );
        })}

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger
            className={cn(
              ITEM,
              inMenu
                ? "text-primary dark:text-foreground"
                : "text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "flex h-7 items-center rounded-full px-4",
                inMenu && "bg-primary/10 dark:bg-accent",
              )}
            >
              <MenuIcon className="size-5" aria-hidden />
            </span>
            Meni
          </DialogTrigger>
          <DialogContent className="top-auto bottom-0 max-h-[85dvh] max-w-full translate-y-0 gap-3 rounded-b-none pb-[calc(1rem+env(safe-area-inset-bottom))] sm:max-w-lg sm:p-4">
            <DialogTitle className="px-2 py-2">Meni</DialogTitle>
            <DialogDescription className="sr-only">
              Sve stranice aplikacije
            </DialogDescription>
            {group(
              null,
              links.filter((link) => !link.group),
            )}
            {group(
              "Podešavanja",
              links.filter((link) => link.group === "settings"),
            )}
          </DialogContent>
        </Dialog>
      </div>
    </nav>
  );
}
