import type { Json } from "@/lib/database.types";

// Polja kontakta koja se prate u istoriji izmena
const FIELD_LABELS = {
  first_name: "Ime",
  last_name: "Prezime",
  company: "Kompanija",
  job_title: "Pozicija",
  email: "Email",
  phone: "Telefon",
  mobile_phone: "Mobilni",
  city: "Grad",
  category: "Kategorija",
  notes: "Beleška",
  gender: "Pol",
  vocative: "Vokativ",
} as const;

export type ContactField = keyof typeof FIELD_LABELS;
export type ContactChange = {
  label: string;
  from: string | null;
  to: string | null;
};

const MAX_VALUE = 300;

function short(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return null;
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}…` : text;
}

// Samo polja koja su zaista promenjena; NULL i prazan tekst su isto
export function contactChanges(
  before: Partial<Record<ContactField, string | null>>,
  after: Partial<Record<ContactField, string | null | undefined>>,
): ContactChange[] {
  const changes: ContactChange[] = [];
  for (const key of Object.keys(FIELD_LABELS) as ContactField[]) {
    if (!(key in after) || after[key] === undefined) continue;
    if ((before[key] ?? "").trim() === (after[key] ?? "").trim()) continue;
    changes.push({
      label: FIELD_LABELS[key],
      from: short(before[key]),
      to: short(after[key]),
    });
  }
  return changes;
}

// Izmene upisane u istoriju stižu nazad kao JSON
export function readChanges(value: Json | undefined): ContactChange[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    if (typeof item.label !== "string") return [];
    const text = (v: Json | undefined) => (typeof v === "string" ? v : null);
    return [{ label: item.label, from: text(item.from), to: text(item.to) }];
  });
}
