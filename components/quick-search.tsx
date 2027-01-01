"use client";

import { useContactHref } from "@/components/contact-link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { quickSearch, type QuickSearchResult } from "@/lib/actions/search";
import type { NavLink } from "@/lib/nav";
import { foldDiacritics } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import {
  ArrowRightIcon,
  LoaderCircleIcon,
  MegaphoneIcon,
  SearchIcon,
  UserIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

type Item = {
  key: string;
  href: string;
  title: string;
  detail: string | null;
  kind: "page" | "contact" | "campaign";
};

const KIND_LABELS: Record<Item["kind"], string> = {
  page: "Stranice",
  contact: "Kontakti",
  campaign: "Kampanje",
};

const KIND_ICONS = {
  page: ArrowRightIcon,
  contact: UserIcon,
  campaign: MegaphoneIcon,
};

// Brza pretraga za celu aplikaciju: Ctrl+K (⌘K na Mac-u) bilo gde
export function QuickSearch({ links }: { links: NavLink[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<QuickSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const requestId = useRef(0);
  const listId = useId();
  const [isMac, setIsMac] = useState(false);

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Rezultati sa servera, sa zadrškom dok se kuca; stariji odgovor ne
  // pregazi noviji
  useEffect(() => {
    const term = query.trim();
    const id = ++requestId.current;
    if (term.length < 2) {
      setResults(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      const data = await quickSearch(term).catch(() => null);
      if (id !== requestId.current) return;
      setResults(data);
      setLoading(false);
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  const contactHref = useContactHref();
  const folded = foldDiacritics(query.trim());
  const pages: Item[] = links
    .filter(
      (link) =>
        !folded ||
        foldDiacritics(link.label).includes(folded) ||
        foldDiacritics(link.description).includes(folded),
    )
    .slice(0, folded ? 4 : links.length)
    .map((link) => ({
      key: `page-${link.href}`,
      href: link.href,
      title: link.label,
      detail: link.description,
      kind: "page",
    }));

  const items: Item[] = [
    ...(results?.contacts ?? []).map<Item>((c) => ({
      key: `contact-${c.id}`,
      href: contactHref(c.id),
      title: c.name,
      detail: c.detail,
      kind: "contact",
    })),
    ...(results?.campaigns ?? []).map<Item>((c) => ({
      key: `campaign-${c.id}`,
      href: `/kampanje/${c.id}`,
      title: c.name,
      detail: null,
      kind: "campaign",
    })),
    ...pages,
  ];

  const safeActive = Math.min(active, Math.max(0, items.length - 1));

  const go = (item: Item | undefined) => {
    if (!item) return;
    setOpen(false);
    setQuery("");
    router.push(item.href);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (items.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((safeActive + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((safeActive - 1 + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(items[safeActive]);
    }
  };

  // Aktivna stavka uvek ostaje vidljiva pri kretanju strelicama
  useEffect(() => {
    document
      .getElementById(`${listId}-${safeActive}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [safeActive, listId]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-2 rounded-full border bg-background px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:h-10"
        aria-label="Brza pretraga (Ctrl+K)"
        aria-keyshortcuts="Control+K Meta+K"
      >
        <SearchIcon className="size-4" aria-hidden />
        <span className="hidden min-[80rem]:inline">Pretraga</span>
        <kbd
          className="hidden rounded border bg-muted px-1.5 font-mono text-xs min-[80rem]:inline"
          aria-hidden
        >
          {isMac ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>

      <Dialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          if (!value) setQuery("");
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="top-2 translate-y-0 gap-0 overflow-hidden p-0 sm:top-[15%] sm:max-w-xl sm:gap-0 sm:p-0"
        >
          <DialogTitle className="sr-only">Brza pretraga</DialogTitle>
          <DialogDescription className="sr-only">
            Kontakti po imenu, firmi, mejlu ili telefonu, kampanje i stranice.
            Strelice biraju, Enter otvara.
          </DialogDescription>

          <div className="flex items-center gap-2 border-b px-3">
            {loading ? (
              <LoaderCircleIcon
                className="size-4 shrink-0 animate-spin text-muted-foreground"
                aria-hidden
              />
            ) : (
              <SearchIcon
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
            )}
            <input
              autoFocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              placeholder="Ime i prezime, firma, mejl, kampanja…"
              className="h-12 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground"
              role="combobox"
              aria-label="Pretraga"
              aria-expanded={items.length > 0}
              aria-controls={listId}
              aria-activedescendant={
                items.length > 0 ? `${listId}-${safeActive}` : undefined
              }
              aria-autocomplete="list"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <ul
            id={listId}
            role="listbox"
            aria-label="Rezultati"
            className="max-h-[50svh] overflow-y-auto p-2"
          >
            {items.map((item, index) => {
              const Icon = KIND_ICONS[item.kind];
              const firstOfKind = items[index - 1]?.kind !== item.kind;
              return (
                <li key={item.key} role="presentation">
                  {firstOfKind && (
                    <p
                      className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground"
                      aria-hidden
                    >
                      {KIND_LABELS[item.kind]}
                    </p>
                  )}
                  <div
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === safeActive}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => go(item)}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm",
                      index === safeActive &&
                        "bg-accent text-accent-foreground",
                    )}
                  >
                    <Icon
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {item.title}
                      </span>
                      {item.detail && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {item.detail}
                        </span>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          <p
            className="border-t px-3 py-2 text-xs text-muted-foreground"
            aria-live="polite"
          >
            {query.trim().length >= 2 && !loading && results
              ? results.contacts.length + results.campaigns.length === 0
                ? "Nema kontakata ni kampanja za ovu pretragu."
                : "↑ ↓ za izbor · Enter otvara · Esc zatvara"
              : "Upiši bar dva slova — npr. „marko petrovic” ili deo mejla."}
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
