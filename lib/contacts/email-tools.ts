// Pomoćne funkcije za alate nad mejlovima kontakata (deli ih pretraživač i
// server).

// Najviše kontakata po jednom pozivu masovnog brisanja
export const DELETE_CHUNK = 200;

// Najviše adresa u jednom unosu za brisanje po mejlu
export const MAX_EMAILS_PER_LOOKUP = 10_000;

// Najviše domena po jednom pozivu DNS provere (pretraživač šalje u delovima)
export const MX_CHUNK = 80;

// Ključ za poređenje sadržaja polja za mejl: bez razmaka i bez obzira na
// velika slova. Polje se poredi celo, kako jeste — "a@x.rs, b@x.rs" je jedan
// unos i poklapa se samo sa kontaktom koji ima baš te dve adrese u polju.
export function emailFieldKey(value: string): string {
  return value.replace(/\s+/g, "").toLowerCase();
}

// Unos za brisanje po mejlu: svaki neprazan red je jedno polje za mejl
// (zarez unutar reda se ne deli). Bez duplikata.
export function parseEmailLines(text: string): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const raw of (text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    const key = emailFieldKey(line);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    lines.push(line);
  }
  return lines;
}

export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at < 1) return null;
  const domain = email
    .slice(at + 1)
    .trim()
    .toLowerCase();
  return domain || null;
}

// Česte greške u kucanju poznatih domena. Neki od ovih domena postoje i
// imaju MX (zauzeli su ih baš zbog grešaka), pa ih DNS provera ne bi uhvatila.
const TYPO_DOMAINS: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.om": "gmail.com",
  "gmaill.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmail.rs": "gmail.com",
  "googlemail.co": "googlemail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yahoo.co": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "hotmial.com": "hotmail.com",
  "hotmai.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotmail.co": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com",
  "outlook.co": "outlook.com",
  "outlook.con": "outlook.com",
  "iclod.com": "icloud.com",
  "icloud.co": "icloud.com",
};

export function suggestDomainFix(domain: string): string | null {
  return TYPO_DOMAINS[domain] ?? null;
}

const DOMAIN_PATTERN =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function isDomain(value: string): boolean {
  return value.length <= 253 && DOMAIN_PATTERN.test(value);
}
