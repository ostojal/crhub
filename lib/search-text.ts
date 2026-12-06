// Pretraga koja prašta kvačice i redosled reči: "petrovic marko" nalazi
// "Marko Petrović", "djordje" i "dorde" nalaze "Đorđe". Deli je klijent i
// server, pa ovde ne sme "server-only".

// Znakovi koji imaju smisla u pretrazi (ime, firma, mejl, telefon); ostalo bi
// u regularnom izrazu ili PostgREST filteru imalo posebno značenje
const ALLOWED = /[^\p{L}\p{N}@._+'\- ]/gu;

export function searchWords(query: string): string[] {
  return query
    .replace(ALLOWED, " ")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
}

// Tekst bez kvačica, za poređenje u pretraživaču
export function foldDiacritics(value: string): string {
  return value
    .toLowerCase()
    .replace(/đ/g, "dj")
    .replace(/[čć]/g, "c")
    .replace(/š/g, "s")
    .replace(/ž/g, "z");
}

// Da li tekst sadrži svaku reč upita (u bilo kom redosledu)
export function matchesSearch(
  haystack: (string | null | undefined)[],
  query: string,
): boolean {
  const words = searchWords(query).map(foldDiacritics);
  if (words.length === 0) return true;
  const text = foldDiacritics(haystack.filter(Boolean).join(" "));
  // "dorde" treba da nađe i "Đorđe" (dj): poredi se i verzija bez "dj"
  const loose = text.replace(/dj/g, "d");
  return words.every(
    (word) => text.includes(word) || loose.includes(word.replace(/dj/g, "d")),
  );
}

const CLASSES: Record<string, string> = {
  c: "[cčćČĆ]",
  č: "[cčćČĆ]",
  ć: "[cčćČĆ]",
  s: "[sšŠ]",
  š: "[sšŠ]",
  z: "[zžŽ]",
  ž: "[zžŽ]",
  d: "[dđĐ]",
  ".": "[.]",
  "+": "[+]",
};

// Regularni izraz (Postgres, bez obzira na velika slova) koji jednu reč
// pronalazi i sa kvačicama i bez njih
export function diacriticPattern(word: string): string {
  let pattern = "";
  const chars = [...word.toLowerCase()];
  for (let i = 0; i < chars.length; i += 1) {
    const char = chars[i];
    if ((char === "d" && chars[i + 1] === "j") || char === "đ") {
      pattern += "(dj|đ|Đ)";
      if (char === "d") i += 1;
      continue;
    }
    pattern += CLASSES[char] ?? char;
  }
  return pattern;
}

// Broj telefona u bilo kom formatu: "0641112222", "064 111 2222" i
// "+381 64 111 2222" se poklapaju. Vraća null ako reč nije broj.
export function phoneDigitsPattern(word: string): string | null {
  const compact = word.replace(/[\s/.\-()]/g, "");
  if (!/^\+?\d{3,}$/.test(compact)) return null;
  const digits = compact
    .replace(/^\+/, "")
    .replace(/^00/, "")
    .replace(/^381/, "")
    .replace(/^0/, "");
  if (digits.length < 3) return null;
  return [...digits].join("[^0-9]*");
}
