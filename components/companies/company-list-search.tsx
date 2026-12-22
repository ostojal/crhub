"use client";

import { SearchInput } from "@/components/ui/search-input";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

// Pretraga spiska firmi: upit stoji u adresi, pa ostaje i posle povratka sa
// stranice firme
export function CompanyListSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [isPending, startTransition] = useTransition();
  const applied = useRef(initial);

  useEffect(() => {
    const term = value.trim();
    if (term === applied.current) return;
    const timer = setTimeout(() => {
      applied.current = term;
      const query = new URLSearchParams({ prikaz: "spisak" });
      if (term) query.set("q", term);
      startTransition(() => router.replace(`/firme?${query}`));
    }, 300);
    return () => clearTimeout(timer);
  }, [value, router]);

  return (
    <SearchInput
      value={value}
      onChange={setValue}
      label="Pretraga firmi"
      placeholder="Naziv ili grad…"
      pending={isPending}
      className="mb-4 sm:max-w-sm"
    />
  );
}
