import "server-only";

import { Resolver } from "node:dns/promises";

// SPF, DKIM i DMARC domena sa kog se šalje. Bez njih Gmail, Outlook i Yahoo
// mejlove iz kampanje šalju u spam ili ih odbijaju.
export type RecordStatus = "ok" | "missing" | "invalid" | "unknown";

export type DomainAuth = {
  domain: string;
  spf: RecordStatus;
  // DKIM ključ stoji pod imenom koje bira provajder, pa se proveravaju samo
  // uobičajena imena: "missing" znači "nije nađen", ne "sigurno ne postoji"
  dkim: RecordStatus;
  dmarc: RecordStatus;
};

const resolver = new Resolver({ timeout: 2500, tries: 2 });

// Adrese na ovim domenima potpisuje sam provajder
const MANAGED = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
]);

const DKIM_SELECTORS = [
  "google",
  "default",
  "selector1",
  "selector2",
  "mail",
  "dkim",
  "k1",
  "k2",
  "k3",
  "s1",
  "s2",
  "smtp",
  "zoho",
  "zmail",
  "protonmail",
  "resend",
  "x",
];

type Lookup = { records: string[] } | "missing" | "unknown";

async function txt(name: string): Promise<Lookup> {
  try {
    const rows = await resolver.resolveTxt(name);
    return { records: rows.map((parts) => parts.join("")) };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    return code === "ENOTFOUND" || code === "ENODATA" ? "missing" : "unknown";
  }
}

function countStatus(lookup: Lookup, prefix: RegExp): RecordStatus {
  if (typeof lookup === "string") return lookup;
  const matches = lookup.records.filter((r) => prefix.test(r.trim()));
  if (matches.length === 0) return "missing";
  // Dva zapisa iste vrste primaoci tumače kao da nema nijednog
  return matches.length === 1 ? "ok" : "invalid";
}

async function checkDkim(domain: string): Promise<RecordStatus> {
  const results = await Promise.all(
    DKIM_SELECTORS.map((s) => txt(`${s}._domainkey.${domain}`)),
  );
  const found = results.some(
    (r) =>
      typeof r !== "string" &&
      r.records.some((record) => /\bp=[A-Za-z0-9+/]/.test(record)),
  );
  if (found) return "ok";
  return results.every((r) => r === "unknown") ? "unknown" : "missing";
}

async function checkDmarc(domain: string): Promise<RecordStatus> {
  const own = countStatus(await txt(`_dmarc.${domain}`), /^v=DMARC1\b/i);
  // Poddomen nasleđuje pravilo glavnog domena
  const labels = domain.split(".");
  if (own !== "missing" || labels.length <= 2) return own;
  const parent = labels.slice(1).join(".");
  return countStatus(await txt(`_dmarc.${parent}`), /^v=DMARC1\b/i);
}

export async function checkDomainAuth(domain: string): Promise<DomainAuth> {
  if (MANAGED.has(domain)) {
    return { domain, spf: "ok", dkim: "ok", dmarc: "ok" };
  }
  const [spf, dkim, dmarc] = await Promise.all([
    txt(domain).then((r) => countStatus(r, /^v=spf1\b/i)),
    checkDkim(domain),
    checkDmarc(domain),
  ]);
  return { domain, spf, dkim, dmarc };
}
