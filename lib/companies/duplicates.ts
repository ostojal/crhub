import { foldDiacritics } from "@/lib/search-text";

// Pravni oblik ne razlikuje firme: "Alfa", "Alfa d.o.o." i "ALFA DOO Beograd"
// se svode na isti ključ kad im je ostatak naziva isti
const LEGAL = new Set([
  "doo",
  "ad",
  "dd",
  "jp",
  "pr",
  "sr",
  "szr",
  "str",
  "ltd",
  "llc",
  "inc",
  "gmbh",
  "plc",
  "kompanija",
  "preduzece",
]);

export function companyKey(name: string): string {
  const words = foldDiacritics(name)
    // "d.o.o." i "d. o. o." → "doo", "a.d." → "ad"
    .replace(/\bd\s*\.?\s*o\s*\.?\s*o\b\.?/g, " doo ")
    .replace(/\ba\s*\.\s*d\b\.?/g, " ad ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const core = words.filter((word) => !LEGAL.has(word));
  // Naziv koji je ceo od takvih reči ("AD") ostaje kakav jeste
  return (core.length > 0 ? core : words).join("");
}

// Grupe od bar dva člana sa istim ključem
export function groupBy<T>(items: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const value = key(item);
    if (!value) continue;
    const group = groups.get(value);
    if (group) group.push(item);
    else groups.set(value, [item]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

type PersonFields = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  email: string | null;
};

// Isti kontakt = isti mejl, ili isto ime i prezime u istoj firmi. Grupe koje
// dele člana se spajaju (A i B imaju isti mejl, B i C isto ime → A, B, C).
export function contactDuplicates<T extends PersonFields>(
  contacts: T[],
): T[][] {
  const parent = new Map(contacts.map((contact) => [contact.id, contact.id]));
  const root = (id: number): number => {
    let current = id;
    while (parent.get(current) !== current) current = parent.get(current)!;
    parent.set(id, current);
    return current;
  };

  const pairs = [
    ...groupBy(contacts, (c) => c.email?.trim().toLowerCase() ?? ""),
    ...groupBy(contacts, (c) => {
      if (!c.first_name?.trim() || !c.last_name?.trim() || !c.company) {
        return "";
      }
      const name = foldDiacritics(`${c.first_name} ${c.last_name}`)
        .replace(/\s+/g, " ")
        .trim();
      return `${name}|${companyKey(c.company)}`;
    }),
  ];
  for (const group of pairs) {
    const first = root(group[0].id);
    for (const contact of group.slice(1)) {
      parent.set(root(contact.id), first);
    }
  }
  return groupBy(contacts, (contact) => String(root(contact.id)));
}
