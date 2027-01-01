import { NAV_LINKS } from "@/lib/nav";

// Strana kontakta se otvara sa mnogo mesta (leadovi kampanje, inbox, zadaci…),
// pa veza nosi i odakle je kliknuto: /contacts/5?from=<putanja>. Po tome
// dugme za povratak zna gde da vrati, zajedno sa filterima i stranom.
const PARAM = "from";

// Duža putanja (npr. kontakt iz kontakta iz kontakta) ostaje bez parametara
const MAX_CHARS = 1000;

// Parametar stiže iz adrese, pa sme da bude samo putanja unutar aplikacije.
// Čita se kroz URL, kao u browseru: "/\evil.com" i "/<tab>/evil.com" su tamo
// tuđi sajt, a "/.//evil.com" se svodi na "//evil.com".
export function safeBackPath(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/")) return null;
  if (raw.length > MAX_CHARS) return null;
  try {
    const base = "http://crhub.invalid";
    const url = new URL(raw, base);
    if (url.origin !== base || url.pathname.startsWith("//")) return null;
    if (url.pathname.startsWith("/api/")) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

export function contactHref(
  contactId: number,
  pathname: string,
  search: string,
): string {
  const full = search ? `${pathname}?${search}` : pathname;
  const from = full.length > MAX_CHARS ? pathname : full;
  return `/contacts/${contactId}?${new URLSearchParams({ [PARAM]: from })}`;
}

// Natpis dugmeta za povratak
export function backLabel(path: string): string {
  const url = new URL(path, "http://crhub.invalid");
  const { pathname } = url;
  const page = Object.values(NAV_LINKS)
    .flat()
    .find((link) => link.href === pathname);
  if (page) return page.label;

  if (pathname.startsWith("/kampanje/")) {
    return url.searchParams.get("tab") === "leadovi"
      ? "Leadovi kampanje"
      : "Kampanja";
  }
  if (pathname.startsWith("/contacts/")) return "Prethodni kontakt";
  if (pathname.startsWith("/firme/")) return "Firma";
  return "Nazad";
}
