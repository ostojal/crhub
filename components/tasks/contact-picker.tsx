"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { quickSearch } from "@/lib/actions/search";
import { XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export type PickedContact = { id: number; name: string };

// Izbor kontakta uz kucanje: rezultati stižu sa servera, a biraju se klikom ili
// strelicama
export function ContactPicker({
  id,
  value,
  onChange,
  placeholder = "Ime, firma ili mejl",
}: {
  id?: string;
  value: PickedContact | null;
  onChange: (contact: PickedContact | null) => void;
  placeholder?: string;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<
    { id: number; name: string; detail: string | null }[] | null
  >(null);
  const [active, setActive] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    const term = query.trim();
    const current = ++request.current;
    if (term.length < 2) return;
    const timer = setTimeout(async () => {
      const data = await quickSearch(term).catch(() => null);
      if (current !== request.current) return;
      setResults(data?.contacts ?? []);
      setActive(0);
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  if (value) {
    return (
      <div className="flex min-h-8 items-center justify-between gap-2 rounded-2xl bg-input/50 py-1 pr-1 pl-3 text-sm">
        <span className="min-w-0 truncate">{value.name}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Ukloni kontakt"
          onClick={() => onChange(null)}
        >
          <XIcon />
        </Button>
      </div>
    );
  }

  const open = query.trim().length >= 2 && results !== null;
  const pick = (index: number) => {
    const item = results?.[index];
    if (!item) return;
    onChange({ id: item.id, name: item.name });
    setQuery("");
    setResults(null);
  };

  return (
    <div className="space-y-1">
      <Input
        id={id}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (!open || !results?.length) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((active + 1) % results.length);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((active - 1 + results.length) % results.length);
          } else if (event.key === "Enter") {
            event.preventDefault();
            pick(active);
          }
        }}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && results?.length ? `${listId}-${active}` : undefined
        }
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Kontakti"
          className="max-h-48 overflow-y-auto rounded-lg border p-1"
        >
          {results?.length === 0 && (
            <li className="px-2 py-2 text-sm text-muted-foreground">
              Nema kontakata za ovu pretragu.
            </li>
          )}
          {results?.map((item, index) => (
            <li
              key={item.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseEnter={() => setActive(index)}
              onClick={() => pick(index)}
              className="cursor-pointer rounded-md px-2 py-2 text-sm aria-selected:bg-accent"
            >
              <span className="block truncate font-medium">{item.name}</span>
              {item.detail && (
                <span className="block truncate text-xs text-muted-foreground">
                  {item.detail}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
