"use client";

import { Input } from "@/components/ui/input";
import { searchCompanies } from "@/lib/actions/companies";
import { useEffect, useRef, useState } from "react";

export type PickedCompany = {
  id: number;
  name: string;
  detail: string;
  // Već ima partnerstvo na aktivnom projektu
  onBoard: boolean;
};

// Pretraga firmi uz kucanje; svaki rezultat je dugme
export function CompanyPicker({
  id,
  exclude,
  skipOnBoard = false,
  onPick,
}: {
  id: string;
  // Firme sa table se vide, ali ne mogu da se izaberu
  skipOnBoard?: boolean;
  // Firma koja se ne nudi (ona sa koje je dijalog otvoren)
  exclude?: number;
  onPick: (company: PickedCompany) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickedCompany[] | null>(null);
  const request = useRef(0);
  const term = query.trim();

  useEffect(() => {
    const current = ++request.current;
    if (term.length < 2) return;
    const timer = setTimeout(async () => {
      const data = await searchCompanies(term).catch(() => []);
      if (current === request.current) setResults(data);
    }, 250);
    return () => clearTimeout(timer);
  }, [term]);

  const shown = results?.filter((company) => company.id !== exclude) ?? [];

  return (
    <div className="space-y-2">
      <Input
        id={id}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Naziv firme"
        autoComplete="off"
      />
      {term.length >= 2 && results && (
        <ul className="max-h-60 overflow-y-auto rounded-lg border p-1">
          {shown.length === 0 && (
            <li className="px-2 py-2 text-sm text-muted-foreground">
              Nema firme sa tim nazivom.
            </li>
          )}
          {shown.map((company) => (
            <li key={company.id}>
              <button
                type="button"
                disabled={skipOnBoard && company.onBoard}
                onClick={() => onPick(company)}
                className="w-full cursor-pointer rounded-md px-2 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:cursor-default disabled:opacity-60"
              >
                <span className="block font-medium break-words">
                  {company.name}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {company.detail}
                  {skipOnBoard && company.onBoard && " (već na tabli)"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
