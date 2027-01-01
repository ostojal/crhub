// Puno ime u jednoj koloni CSV-a ("Ime i prezime") deli se pri uvozu na ime i
// prezime, jer oslovljavanje i {{ime}} u mejlovima koriste samo ime. Koriste ga
// oba uvoza: kontakti i leadovi kampanje.

export const FULL_NAME_FIELDS = [
  { key: "full_name", label: "Ime i prezime" },
  { key: "full_name_reversed", label: "Prezime i ime" },
] as const;

export type FullNameField = (typeof FULL_NAME_FIELDS)[number]["key"];

export function isFullNameField(target: string): target is FullNameField {
  return FULL_NAME_FIELDS.some((f) => f.key === target);
}

// Ime može da dođe iz jedne kolone sa punim imenom ili iz odvojenih, ne iz oba
export function isSameImportField(a: string, b: string): boolean {
  const isNamePart = (t: string) => t === "first_name" || t === "last_name";
  return (
    a === b ||
    (isFullNameField(a) && (isFullNameField(b) || isNamePart(b))) ||
    (isFullNameField(b) && isNamePart(a))
  );
}

// Titula ispred imena bi postala ime ("Poštovani dr"), pa se izostavlja
const TITLES = new Set([
  "dr",
  "prof",
  "profdr",
  "doc",
  "docdr",
  "mr",
  "mrs",
  "ms",
  "msc",
  "phd",
  "mba",
  "ing",
  "inž",
  "inz",
  "dipl",
  "dipling",
  "diplinž",
  "spec",
  "akad",
  "g",
  "gdin",
  "gđa",
  "gdja",
  "gđica",
  "gospodin",
  "gospođa",
  "gospodja",
]);

function isTitle(word: string): boolean {
  return TITLES.has(word.toLowerCase().replace(/[.\-]/g, ""));
}

// "Petar Petrović" → ime i prezime. Kod tri i više reči ime je samo jedna:
// dvostruko prezime je mnogo češće od dvostrukog imena.
export function splitFullName(
  value: string,
  field: FullNameField = "full_name",
): { first_name: string; last_name: string } {
  let titled = false;
  const parts = value
    .normalize("NFC")
    .split(",")
    .map((part) => {
      const words = part.split(/\s+/).filter(Boolean);
      const start = words.findIndex((word) => !isTitle(word));
      if (start !== 0 && words.length > 0) titled = true;
      return start < 0 ? [] : words.slice(start);
    })
    .filter((words) => words.length > 0);
  const [words = [], ...rest] = parts;
  const tail = rest.map((part) => part.join(" ")).join(", ");

  if (words.length === 1) {
    // "Petrović, Petar"
    if (tail) return { first_name: tail, last_name: words[0] };
    // "dr Petrović" je prezime, a "Petar" ime
    return titled || field === "full_name_reversed"
      ? { first_name: "", last_name: words[0] }
      : { first_name: words[0], last_name: "" };
  }

  const first = field === "full_name_reversed" ? words.pop() : words.shift();
  // "Petar Petrović, direktor": višak ostaje uz prezime, da se ne izgubi
  return {
    first_name: first ?? "",
    last_name: [words.join(" "), tail].filter(Boolean).join(", "),
  };
}

const FULL_NAME_HEADER =
  /^((puno )?ime (i )?prezime( .*)?|imeprezime|puno ime|full ?name|name (and )?surname|first name (and )?last name|kontakt osoba|osoba za kontakt|contact (name|person))$/;
const REVERSED_HEADER =
  /^(prezime (i )?ime( .*)?|prezimeime|surname (and )?name|last name (and )?first name)$/;

// Naziv kolone → polje za puno ime ("IME_I_PREZIME", "Ime/prezime", "Full Name")
export function fullNameFieldOf(header: string): FullNameField | null {
  const name = header
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, " ")
    .trim();
  if (FULL_NAME_HEADER.test(name)) return "full_name";
  if (REVERSED_HEADER.test(name)) return "full_name_reversed";
  return null;
}

// Dopunjava predlog kolona punim imenom. Odvojene kolone za ime i prezime imaju
// prednost; kolona „Ime” bez para u kojoj su ime i prezime je takođe puno ime.
export function withFullNameColumn<T extends string>(
  targets: T[],
  headers: string[],
  rows: string[][],
  skip: T,
): (T | FullNameField)[] {
  const isPart = (t: string) => t === "first_name" || t === "last_name";
  if (targets.filter(isPart).length === 2) return targets;

  const byHeader = headers.findIndex((h) => fullNameFieldOf(h));
  if (byHeader >= 0) {
    const field = fullNameFieldOf(headers[byHeader])!;
    return targets.map((t, i) =>
      i === byHeader ? field : isPart(t) ? skip : t,
    );
  }

  const first = targets.findIndex((t) => t === "first_name");
  if (first < 0) return targets;
  const filled = rows
    .map((row) => row[first]?.trim())
    .filter((value): value is string => !!value)
    .slice(0, 50);
  const full = filled.filter((value) => splitFullName(value).last_name).length;
  return full > filled.length / 2
    ? targets.map((t, i) => (i === first ? "full_name" : t))
    : targets;
}
