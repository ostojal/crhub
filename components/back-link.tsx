"use client";

import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const normalized = (href: string) => {
  const url = new URL(href, window.location.href);
  return `${url.origin}${url.pathname}?${new URLSearchParams(url.search)}`;
};

// Navigation API još nije u TypeScript-ovim tipovima
type NavigationApi = {
  currentEntry: { index: number } | null;
  entries: () => { url: string | null }[];
};

// Da li je strana na koju vodi dugme baš prethodna u istoriji browsera
function isPreviousEntry(href: string): boolean {
  // Stariji browseri ga nemaju, pa tamo ostaje obična veza
  const { navigation } = window as { navigation?: NavigationApi };
  if (!navigation) return false;
  const index = navigation.currentEntry?.index ?? 0;
  const previous = navigation.entries()[index - 1]?.url;
  return !!previous && normalized(previous) === normalized(href);
}

// Povratak na stranu sa koje se došlo. Kad je to prethodna strana u istoriji,
// vraća se kroz istoriju, pa ostaje i mesto do kog je lista bila skrolovana.
export function BackLink({ href, label }: { href: string; label: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onNavigate={(event) => {
        if (!isPreviousEntry(href)) return;
        event.preventDefault();
        router.back();
      }}
      className="mb-4 inline-flex items-center gap-1 text-sm text-foreground/60 hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" />
      {label}
    </Link>
  );
}
