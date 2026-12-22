// Deljeno između klijenta (pregled u kompozeru) i servera (ponovna zamena
// pre slanja), pa ovde ne sme "server-only".

import {
  contactVocative,
  dearWord,
  fullSalutation,
  respectedWord,
} from "./salutation";

export type PlaceholderContact = {
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  job_title: string | null;
  city: string | null;
  // Ručno podešen pol ("m"/"f") i oblik imena za oslovljavanje; bez njih
  // se pogađa po imenu (lib/email/salutation.ts)
  gender?: string | null;
  vocative?: string | null;
};

// Osoba koja šalje mejl — onaj ko je prijavljen i sa čijeg Gmail naloga
// poruka odlazi
export type PlaceholderSender = {
  full_name: string | null;
  email: string;
};

// Google vraća jedno polje sa punim imenom, pa se ime i prezime razdvajaju
// na prvom razmaku
function firstName(fullName: string | null): string {
  return fullName?.trim().split(/\s+/)[0] ?? "";
}

function lastName(fullName: string | null): string {
  const parts = fullName?.trim().split(/\s+/) ?? [];
  return parts.slice(1).join(" ");
}

const CONTACT_RESOLVERS: Record<
  string,
  (contact: PlaceholderContact) => string
> = {
  ime: (c) => c.first_name ?? "",
  ime_vokativ: (c) => contactVocative(c),
  prezime: (c) => c.last_name ?? "",
  firma: (c) => c.company ?? "",
  pozicija: (c) => c.job_title ?? "",
  grad: (c) => c.city ?? "",
  oslovljavanje: (c) => fullSalutation(c),
  poštovani: (c) => respectedWord(c),
  postovani: (c) => respectedWord(c),
  dragi: (c) => dearWord(c),
};

const SENDER_RESOLVERS: Record<string, (sender: PlaceholderSender) => string> =
  {
    moje_ime: (s) => firstName(s.full_name),
    moje_prezime: (s) => lastName(s.full_name),
    moje_ime_i_prezime: (s) => s.full_name ?? "",
    moj_email: (s) => s.email,
  };

export const CONTACT_PLACEHOLDERS = Object.keys(CONTACT_RESOLVERS).filter(
  // Varijanta bez kvačica radi, ali se ne nudi u listi
  (key) => key !== "postovani",
);
export const SENDER_PLACEHOLDERS = Object.keys(SENDER_RESOLVERS);
export const PLACEHOLDER_TOKENS = [
  ...CONTACT_PLACEHOLDERS,
  ...SENDER_PLACEHOLDERS,
];

// Prihvata i {{ime}} i {{ Ime }}. Nepoznat placeholder se namerno ostavlja
// kakav jeste — vidi se u kompozeru pre slanja, umesto da tiho nestane.
const PLACEHOLDER_PATTERN = /\{\{\s*([a-zA-Zčćžšđ_]+)\s*\}\}/g;

// Prazno polje ne sme da ostavi rupu u rečenici: "Zdravo {{ime}}," bez imena
// treba da bude "Zdravo,", a ne "Zdravo ,". Ispred interpunkcije (ili na kraju)
// se zato umesto vrednosti upisuje oznaka, koja se zatim briše zajedno sa
// razmacima ispred nje.
const EMPTY_MARK = "\u0000";

export function emptyValue(text: string, end: number): string {
  return /^[,.!?;:)]|^\s*$|^\s*(<br|<\/)/i.test(text.slice(end, end + 10))
    ? EMPTY_MARK
    : "";
}

export function joinEmptyValues(text: string): string {
  return text.replace(/(?:[ \t\u00a0]|&nbsp;)*\u0000/g, "");
}

export function applyPlaceholders(
  text: string,
  contact: PlaceholderContact,
  sender?: PlaceholderSender | null,
): string {
  const filled = text.replace(
    PLACEHOLDER_PATTERN,
    (match, token: string, offset: number, whole: string) => {
      const value = resolvePlaceholder(token, contact, sender);
      if (value === null) return match;
      return value || emptyValue(whole, offset + match.length);
    },
  );
  return joinEmptyValues(filled);
}

// Polja kontakta koja tekst koristi, a ovom kontaktu su prazna
export function emptyPlaceholders(
  text: string,
  contact: PlaceholderContact,
): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER_PATTERN)) {
    const key = match[1].toLowerCase();
    const resolve = CONTACT_RESOLVERS[key];
    if (resolve && !resolve(contact).trim()) found.add(key);
  }
  return [...found];
}

// Vrednost jednog placeholdera (bez zagrada), ili null kad je nepoznat.
// Kampanje ga koriste za sopstvenu sintaksu sa rezervnom vrednošću i
// dodatnim poljima iz CSV-a (lib/campaigns/render.ts).
export function resolvePlaceholder(
  token: string,
  contact: PlaceholderContact,
  sender?: PlaceholderSender | null,
): string | null {
  const key = token.toLowerCase();

  const resolveContact = CONTACT_RESOLVERS[key];
  if (resolveContact) return resolveContact(contact).trim();

  const resolveSender = SENDER_RESOLVERS[key];
  if (resolveSender && sender) return resolveSender(sender).trim();

  return null;
}

export function hasUnknownPlaceholders(text: string): boolean {
  for (const match of text.matchAll(PLACEHOLDER_PATTERN)) {
    const key = match[1].toLowerCase();
    if (!CONTACT_RESOLVERS[key] && !SENDER_RESOLVERS[key]) return true;
  }
  return false;
}

// Opisi za listu predloga (autocomplete) i pomoć u editoru
export const PLACEHOLDER_INFO: Record<
  string,
  { label: string; example: string }
> = {
  ime: { label: "Ime kontakta", example: "Predrag" },
  ime_vokativ: { label: "Ime u vokativu", example: "Predraže / Ljubice" },
  oslovljavanje: {
    label: "Poštovani/a + ime u vokativu",
    example: "Poštovani Predraže",
  },
  poštovani: {
    label: "Poštovani ili Poštovana, po polu",
    example: "Poštovana",
  },
  dragi: { label: "Dragi ili Draga, po polu", example: "Dragi" },
  prezime: { label: "Prezime kontakta", example: "Petrović" },
  firma: { label: "Firma", example: "Acme d.o.o." },
  pozicija: { label: "Pozicija", example: "Direktor prodaje" },
  grad: { label: "Grad", example: "Beograd" },
  moje_ime: { label: "Tvoje ime", example: "Marko" },
  moje_prezime: { label: "Tvoje prezime", example: "Marković" },
  moje_ime_i_prezime: {
    label: "Tvoje ime i prezime",
    example: "Marko Marković",
  },
  moj_email: { label: "Tvoj mejl", example: "ime@firma.rs" },
  odjava: { label: "Link za odjavu (kampanje)", example: "odjavite se" },
};
