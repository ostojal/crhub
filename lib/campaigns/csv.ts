// Čitanje CSV fajla za import leadova (u pretraživaču). Podržava zarez, tačku
// sa zarezom (Excel na srpskom podešavanju) i tab, polja pod navodnicima i
// nove redove unutar polja.

export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => ({
    d,
    n: firstLine.split(d).length - 1,
  }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0].n > 0 ? counts[0].d : ",";
}

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);

  return rows.map((r) => r.map((cell) => cell.trim()));
}

export const LEAD_FIELDS = [
  {
    key: "email",
    label: "Email",
    aliases: ["email", "e-mail", "mejl", "mail", "email address", "adresa"],
  },
  {
    key: "first_name",
    label: "Ime",
    aliases: ["ime", "first name", "firstname", "first_name", "name"],
  },
  {
    key: "last_name",
    label: "Prezime",
    aliases: ["prezime", "last name", "lastname", "last_name", "surname"],
  },
  {
    key: "company",
    label: "Firma",
    aliases: [
      "firma",
      "kompanija",
      "company",
      "company name",
      "organizacija",
      "organization",
    ],
  },
  {
    key: "job_title",
    label: "Pozicija",
    aliases: [
      "pozicija",
      "funkcija",
      "title",
      "job title",
      "job_title",
      "position",
      "radno mesto",
    ],
  },
  { key: "city", label: "Grad", aliases: ["grad", "city", "mesto"] },
  {
    key: "phone",
    label: "Telefon",
    aliases: ["telefon", "phone", "tel", "mobilni", "mobile"],
  },
  {
    key: "gender",
    label: "Pol (m/ž)",
    aliases: ["pol", "gender", "sex", "rod"],
  },
  {
    key: "vocative",
    label: "Ime u vokativu",
    aliases: ["vokativ", "vocative", "oslovljavanje", "ime_vokativ"],
  },
] as const;

export type LeadFieldKey = (typeof LEAD_FIELDS)[number]["key"];

// Automatsko prepoznavanje kolona po nazivu
export function guessMapping(
  headers: string[],
): Partial<Record<LeadFieldKey, number>> {
  const mapping: Partial<Record<LeadFieldKey, number>> = {};
  const normalized = headers.map((h) => h.trim().toLowerCase());

  for (const field of LEAD_FIELDS) {
    const index = normalized.findIndex((h) =>
      (field.aliases as readonly string[]).includes(h),
    );
    if (index >= 0 && !Object.values(mapping).includes(index)) {
      mapping[field.key] = index;
    }
  }

  // Ako nijedna kolona ne liči na email, uzmi onu u kojoj su vrednosti mejlovi
  return mapping;
}

export function guessEmailColumn(rows: string[][]): number | null {
  const sample = rows.slice(0, 20);
  const width = Math.max(0, ...sample.map((r) => r.length));
  for (let col = 0; col < width; col += 1) {
    const hits = sample.filter((r) => /@/.test(r[col] ?? "")).length;
    if (hits >= Math.max(1, Math.floor(sample.length / 2))) return col;
  }
  return null;
}
