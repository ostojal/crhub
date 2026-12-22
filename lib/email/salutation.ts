// Oslovljavanje na srpskom: pol po imenu i ime u vokativu
// ("Poštovani Predraže", "Poštovana Ljubice"). Deli ga klijent (pregled) i
// server (slanje), pa ovde ne sme "server-only".
//
// Pravila pokrivaju uobičajena imena; za izuzetke se na kontaktu ručno
// upisuju pol i oblik imena (vidi contacts.gender i contacts.vocative).

export type Gender = "m" | "f";

// Muška imena na -a (inače bi ispala ženska)
const MALE_A = new Set([
  "nikola",
  "luka",
  "ilija",
  "andrija",
  "matija",
  "nemanja",
  "strahinja",
  "aleksa",
  "saša",
  "sasa",
  "siniša",
  "sinisa",
  "miša",
  "misa",
  "jakša",
  "jaksa",
  "sava",
  "toma",
  "kosta",
  "pera",
  "đura",
  "djura",
  "mika",
  "žika",
  "zika",
  "laza",
  "raša",
  "rasa",
  "vasa",
  "steva",
  "joca",
  "boža",
  "boza",
  "mića",
  "ivica",
  "jovica",
  "perica",
  "đokica",
  "djokica",
  "zaharija",
  "jeremija",
  "mirza",
  "dika",
  "braca",
  "gavra",
]);

// Ženska imena koja se ne završavaju na -a
const FEMALE_OTHER = new Set([
  "ines",
  "nives",
  "doris",
  "karmen",
  "mirjam",
  "miriam",
  "ruth",
  "rut",
  "ivon",
  "dolores",
  "agnes",
  "beatris",
  "ester",
  "nikolet",
  "emili",
]);

// Ženska imena koja se u vokativu menjaju na -o (Majo, Nado, Vero…)
const FEMALE_O = new Set([
  "maja",
  "nada",
  "vera",
  "mira",
  "zora",
  "dara",
  "mara",
  "seka",
  "goca",
  "ceca",
  "beka",
  "bilja",
  "ljilja",
  "boba",
  "buba",
  "duda",
  "gaga",
  "jeca",
  "maca",
  "neca",
  "vesa",
  "baja",
]);

// Muška imena sa nepostojanim a i druga nepravilna (Petar → Petre)
const MALE_IRREGULAR: Record<string, string> = {
  petar: "petre",
  aleksandar: "aleksandre",
  dimitar: "dimitre",
  pavao: "pavle",
  // Upisano bez kvačica — vokativ ipak ide pravilno
  milos: "milošu",
  uros: "urošu",
};

function firstWord(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

export function parseGender(value: string | null | undefined): Gender | null {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return null;
  // Prva reč do razmaka ili znaka. Ne koristi se \b: za njega "ž" nije slovo,
  // pa se "ž" nije prepoznavalo.
  const word = v.match(/^\p{L}+/u)?.[0] ?? "";
  if (/^(m|mu[šs]k[aio]|mu[šs]karac|male|man|mr)$/.test(word)) return "m";
  if (
    /^(ž|z|f|[žz]ensk[aio]|[žz]ena|female|woman|mrs|ms|gđa|gdja|gospođa)$/.test(
      word,
    )
  ) {
    return "f";
  }
  return null;
}

export function guessGender(name: string | null | undefined): Gender | null {
  const word = firstWord(name).toLowerCase();
  if (!word) return null;
  // Složeno ime ("Ana-Marija") nosi pol prvog dela
  const first = word.split("-")[0];
  if (MALE_A.has(first)) return "m";
  if (FEMALE_OTHER.has(first)) return "f";
  return first.endsWith("a") ? "f" : "m";
}

// Vokativ jedne reči, malim slovima
function vocativeLower(word: string, gender: Gender): string {
  if (gender === "f") {
    if (word.endsWith("ica")) return `${word.slice(0, -1)}e`;
    if (FEMALE_O.has(word)) return `${word.slice(0, -1)}o`;
    return word;
  }

  if (MALE_IRREGULAR[word]) return MALE_IRREGULAR[word];
  // Ivica → Ivice
  if (word.endsWith("ica")) return `${word.slice(0, -1)}e`;
  // Nikola, Marko, Đorđe, Pavle… ostaju isti
  if (/[aeiou]$/.test(word)) return word;
  // Palatalizacija: Vuk → Vuče, Predrag → Predraže
  if (word.endsWith("k")) return `${word.slice(0, -1)}če`;
  if (word.endsWith("g")) return `${word.slice(0, -1)}že`;
  if (word.endsWith("h")) return `${word.slice(0, -1)}še`;
  // Meki suglasnici: Miloš → Milošu, Andrej → Andreju
  if (/(j|š|ž|č|ć|đ)$/.test(word)) return `${word}u`;
  // Jovan → Jovane, Vladimir → Vladimire
  return `${word}e`;
}

// Prenosi velika slova sa originala: "PREDRAG" → "PREDRAŽE",
// "Predrag" → "Predraže"
function matchCase(original: string, result: string): string {
  if (original.length > 1 && original === original.toUpperCase()) {
    return result.toUpperCase();
  }
  if (original[0] && original[0] === original[0].toUpperCase()) {
    return result.charAt(0).toUpperCase() + result.slice(1);
  }
  return result;
}

export function vocativeOf(
  name: string | null | undefined,
  gender?: Gender | null,
): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "";
  // Više reči ("Ana Marija") se ne menja — sigurnije nego pogađati
  if (/\s/.test(trimmed)) return trimmed;

  const resolvedGender = gender ?? guessGender(trimmed) ?? "m";
  const parts = trimmed.split("-");
  return parts
    .map((part) =>
      matchCase(part, vocativeLower(part.toLowerCase(), resolvedGender)),
    )
    .join("-");
}

export type SalutationContact = {
  first_name: string | null;
  gender?: string | null;
  vocative?: string | null;
};

export function contactGender(contact: SalutationContact): Gender | null {
  return parseGender(contact.gender) ?? guessGender(contact.first_name);
}

export function contactVocative(contact: SalutationContact): string {
  const manual = contact.vocative?.trim();
  if (manual) return manual;
  return vocativeOf(contact.first_name, parseGender(contact.gender));
}

// "Poštovani" / "Poštovana"; bez imena i pola muški rod (uobičajeno u
// poslovnim mejlovima)
export function respectedWord(contact: SalutationContact): string {
  return contactGender(contact) === "f" ? "Poštovana" : "Poštovani";
}

export function dearWord(contact: SalutationContact): string {
  return contactGender(contact) === "f" ? "Draga" : "Dragi";
}

export function fullSalutation(contact: SalutationContact): string {
  return `${respectedWord(contact)} ${contactVocative(contact)}`.trim();
}
