"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { LoaderCircleIcon, SearchIcon, XIcon } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";

// Polje za pretragu: ikonica, dugme za brisanje, Esc briše, a "/" bilo gde na
// stranici prebacuje fokus u polje (kao na GitHub-u, Gmail-u…)
export function SearchInput({
  value,
  onChange,
  placeholder = "Pretraga…",
  label,
  pending = false,
  shortcut = true,
  className,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  // Tekst za čitače ekrana
  label: string;
  // Pretraga je u toku (npr. server još nije vratio rezultate)
  pending?: boolean;
  shortcut?: boolean;
  className?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const ownRef = useRef<HTMLInputElement>(null);
  const localRef = inputRef ?? ownRef;

  useEffect(() => {
    if (!shortcut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      localRef.current?.focus();
      localRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcut, localRef]);

  return (
    <div className={cn("relative w-full", className)}>
      {pending ? (
        <LoaderCircleIcon
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
          aria-hidden
        />
      ) : (
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
      )}
      <Input
        ref={localRef}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value) {
            event.preventDefault();
            onChange("");
          }
        }}
        placeholder={placeholder}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        className="pr-16 pl-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => {
            onChange("");
            localRef.current?.focus();
          }}
          className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          aria-label="Obriši pretragu"
        >
          <XIcon className="size-4" />
        </button>
      ) : (
        shortcut && (
          <kbd
            className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border bg-muted px-1.5 font-mono text-xs text-muted-foreground sm:block"
            aria-hidden
          >
            /
          </kbd>
        )
      )}
    </div>
  );
}
