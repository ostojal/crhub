// Personalizacija teksta kampanje. Deli je klijent (pregled u editoru) i
// server (slanje), pa ovde ne sme "server-only".
//
// Podržano:
//   {{ime}}, {{firma}}, {{moje_ime}} …   — isti placeholderi kao u kompozeru
//   {{bilo_koja_kolona}}                 — dodatne kolone iz CSV importa
//   {{ime | Poštovani}}                  — rezervna vrednost kad polje je prazno
//   {Zdravo|Pozdrav|Dobar dan}           — spintax: nasumično jedna od opcija

import {
  CONTACT_PLACEHOLDERS,
  emptyValue,
  joinEmptyValues,
  resolvePlaceholder,
  SENDER_PLACEHOLDERS,
  type PlaceholderContact,
  type PlaceholderSender,
} from "@/lib/email/placeholders";

const PLACEHOLDER = /\{\{\s*([\p{L}\p{N}_]+)\s*(?:\|([^{}]*))?\}\}/gu;
const SPINTAX = /\{([^{}]*\|[^{}]*)\}/g;
// Bez /g: test() sa globalnim izrazom pamti lastIndex između poziva
const HAS_SPINTAX = /\{[^{}]*\|[^{}]*\}/;

// Link za odjavu se upisuje pri slanju (vidi lib/campaigns/engine.ts)
export const UNSUBSCRIBE_PLACEHOLDER = "odjava";

export const BUILTIN_PLACEHOLDERS = [
  ...CONTACT_PLACEHOLDERS,
  ...SENDER_PLACEHOLDERS,
  UNSUBSCRIBE_PLACEHOLDER,
];

// Naslov CSV kolone → ključ placeholdera: "Prvi red" → "prvi_red"
export function normalizeFieldKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
}

// Deterministički generator: isti lead i korak uvek dobijaju istu
// kombinaciju spintax-a (pregled = ono što će otići)
function seededRandom(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function applySpintax(text: string, seed: number): string {
  const random = seededRandom(seed);
  let result = text;
  // Ugnežđen spintax se razrešava iznutra ka spolja
  for (let i = 0; i < 5 && HAS_SPINTAX.test(result); i += 1) {
    result = result.replace(SPINTAX, (_, options: string) => {
      const choices = options.split("|");
      return choices[Math.floor(random() * choices.length)] ?? "";
    });
  }
  return result;
}

export type RenderInput = {
  contact: PlaceholderContact;
  sender: PlaceholderSender | null;
  custom: Record<string, string>;
  seed: number;
  // HTML telo: vrednosti iz baze se escape-uju da ne bi ubacile markup
  html?: boolean;
};

function escape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderCampaignText(text: string, input: RenderInput): string {
  const withValues = text.replace(
    PLACEHOLDER,
    (
      match,
      token: string,
      fallback: string | undefined,
      offset: number,
      whole: string,
    ) => {
      const key = token.toLowerCase();
      // Link za odjavu ostaje za kraj — zna ga tek server pri slanju
      if (key === UNSUBSCRIBE_PLACEHOLDER) return match;

      const value =
        resolvePlaceholder(key, input.contact, input.sender) ??
        input.custom[key] ??
        null;

      const resolved = value?.trim()
        ? value.trim()
        : (fallback?.trim() ?? null);
      // Nepoznat placeholder bez rezervne vrednosti ostaje vidljiv — slanje
      // ga prepoznaje i ne šalje polu-personalizovan mejl
      if (resolved === null && value === null) return match;
      if (!resolved) return emptyValue(whole, offset + match.length);

      return input.html ? escape(resolved) : resolved;
    },
  );

  return applySpintax(joinEmptyValues(withValues), input.seed);
}

// Placeholderi koji su ostali nezamenjeni posle renderovanja
export function unresolvedPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER)) {
    const key = match[1].toLowerCase();
    if (key !== UNSUBSCRIBE_PLACEHOLDER) found.add(key);
  }
  return [...found];
}

// Placeholderi bez kojih mejl ne može da ode (za proveru pre pokretanja
// kampanje). Polje sa rezervnom vrednošću — {{polje | tekst}} — ne mora da
// postoji, pa se ne računa.
export function requiredPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER)) {
    if (match[2] === undefined) found.add(match[1].toLowerCase());
  }
  return [...found];
}

// Delovi teksta koje razume samo kampanja: u običnom mejlu bi ostali ovako
// kako su napisani. Bitno kad se mejl iz kampanje sačuva kao šablon.
export function campaignOnlyParts(text: string): string[] {
  const found = new Set<string>();
  const rest = text.replace(PLACEHOLDER, (match, token: string, fallback) => {
    const key = token.toLowerCase();
    const known =
      key === "postovani" ||
      CONTACT_PLACEHOLDERS.includes(key) ||
      SENDER_PLACEHOLDERS.includes(key);
    if (!known || fallback !== undefined) found.add(match);
    return "";
  });
  for (const match of rest.matchAll(SPINTAX)) found.add(match[0]);
  return [...found];
}

export function spintaxSeed(leadId: number, step: number): number {
  return leadId * 7919 + step * 104729;
}
