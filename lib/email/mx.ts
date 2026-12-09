import "server-only";

import { Resolver } from "node:dns/promises";

// Da li domen uopšte prima poštu, po DNS-u (bez slanja i bez SMTP upita).
// - ok:        ima MX zapis, ili bar A/AAAA (RFC 5321 — implicitni MX)
// - no_mail:   domen postoji, ali nema gde da primi poštu (nema MX ni A, ili
//              ima "null MX" iz RFC 7505 — izričito odbija poštu)
// - not_found: domen ne postoji (NXDOMAIN)
// - unknown:   DNS nije odgovorio (timeout, SERVFAIL) — ne znači da je loš
export type MailDomainStatus = "ok" | "no_mail" | "not_found" | "unknown";

const resolver = new Resolver({ timeout: 2500, tries: 2 });

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code;
}

async function hasAddress(domain: string): Promise<MailDomainStatus> {
  const results = await Promise.allSettled([
    resolver.resolve4(domain),
    resolver.resolve6(domain),
  ]);
  if (results.some((r) => r.status === "fulfilled" && r.value.length > 0)) {
    return "ok";
  }
  const codes = results.map((r) =>
    r.status === "rejected" ? errorCode(r.reason) : "ENODATA",
  );
  if (codes.includes("ENOTFOUND")) return "not_found";
  if (codes.every((c) => c === "ENODATA")) return "no_mail";
  return "unknown";
}

export async function checkMailDomain(
  domain: string,
): Promise<MailDomainStatus> {
  try {
    const records = await resolver.resolveMx(domain);
    if (records.length === 0) return await hasAddress(domain);
    // Null MX: jedini zapis pokazuje na "." (Node ga vraća kao prazan string)
    const real = records.filter((r) => r.exchange !== "" && r.exchange !== ".");
    return real.length > 0 ? "ok" : "no_mail";
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOTFOUND") return "not_found";
    if (code === "ENODATA") return await hasAddress(domain);
    return "unknown";
  }
}

// Više domena odjednom, ali najviše `limit` DNS upita u isto vreme
export async function checkMailDomains(
  domains: string[],
  limit = 10,
): Promise<Record<string, MailDomainStatus>> {
  const result: Record<string, MailDomainStatus> = {};
  let next = 0;
  const worker = async () => {
    while (next < domains.length) {
      const domain = domains[next];
      next += 1;
      result[domain] = await checkMailDomain(domain);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, domains.length) }, worker),
  );
  return result;
}
