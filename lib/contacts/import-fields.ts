// Polja kontakta na koja se mapiraju kolone CSV-a pri uvozu (deli ga
// pretraživač i server). Aliasi služe za automatski predlog po nazivu kolone.

export const CONTACT_IMPORT_FIELDS = [
  {
    key: "first_name",
    label: "Ime",
    aliases: [
      "ime",
      "name",
      "first name",
      "firstname",
      "first_name",
      "given name",
    ],
  },
  {
    key: "last_name",
    label: "Prezime",
    aliases: [
      "prezime",
      "last name",
      "lastname",
      "last_name",
      "surname",
      "family name",
    ],
  },
  {
    key: "email",
    label: "Email",
    aliases: [
      "email",
      "e-mail",
      "mejl",
      "mail",
      "email address",
      "e-mail address",
      "adresa",
    ],
  },
  {
    key: "company",
    label: "Kompanija",
    aliases: [
      "firma",
      "kompanija",
      "company",
      "company name",
      "organizacija",
      "organization",
      "preduzeće",
      "preduzece",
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
  {
    key: "phone",
    label: "Telefon",
    aliases: ["telefon", "phone", "tel", "fiksni", "phone number"],
  },
  {
    key: "mobile_phone",
    label: "Mobilni telefon",
    aliases: ["mobilni", "mobile", "mobile phone", "mob", "cell"],
  },
  { key: "city", label: "Grad", aliases: ["grad", "city", "mesto"] },
  {
    key: "category",
    label: "Kategorija",
    aliases: ["kategorija", "category", "tip", "vrsta"],
  },
  {
    key: "notes",
    label: "Beleška",
    aliases: ["beleška", "beleska", "napomena", "notes", "note", "komentar"],
  },
  {
    key: "gender",
    label: "Pol (m/ž)",
    aliases: ["pol", "gender", "sex", "rod"],
  },
  {
    key: "vocative",
    label: "Ime u vokativu",
    aliases: ["vokativ", "vocative", "oslovljavanje"],
  },
] as const;

export type ContactImportField = (typeof CONTACT_IMPORT_FIELDS)[number]["key"];

export type ContactImportRow = Partial<Record<ContactImportField, string>>;

// Najviše redova po jednom pozivu servera; klijent deli fajl na delove
export const CONTACT_IMPORT_CHUNK = 500;
export const MAX_CONTACT_IMPORT_ROWS = 10_000;

// Predlog mapiranja po nazivima kolona: indeks kolone → polje
export function guessContactColumns(
  headers: string[],
): (ContactImportField | null)[] {
  const normalized = headers.map((h) => h.trim().toLowerCase());
  const result: (ContactImportField | null)[] = normalized.map(() => null);

  for (const field of CONTACT_IMPORT_FIELDS) {
    const index = normalized.findIndex(
      (h, i) =>
        result[i] === null && (field.aliases as readonly string[]).includes(h),
    );
    if (index >= 0) result[index] = field.key;
  }

  return result;
}
