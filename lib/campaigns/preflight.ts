import "server-only";

import { getContactStatuses } from "@/lib/contact-status";
import type { CampaignRow, Database } from "@/lib/database.types";
import { plural } from "@/lib/dates";
import { checkDomainAuth, type DomainAuth } from "@/lib/email/domain-auth";
import {
  CONTACT_PLACEHOLDERS,
  resolvePlaceholder,
} from "@/lib/email/placeholders";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadBlocklist } from "./blocklist";
import { CLOSED_CONTACT_STATUSES } from "./constants";
import { BUILTIN_PLACEHOLDERS, requiredPlaceholders } from "./render";

type Client = SupabaseClient<Database>;

export type PreflightIssue = {
  title: string;
  detail?: string;
  // Nekoliko adresa kao primer
  examples?: string[];
};

export type Preflight = {
  // Dok ih ima, kampanja ne može da se pokrene
  blockers: PreflightIssue[];
  // Vredi pogledati, ali ne zaustavljaju
  warnings: PreflightIssue[];
  // Šta je provereno i u redu
  passed: string[];
  activeLeads: number;
};

const MAX_LEADS = 20_000;
const EXAMPLES = 5;

function leadsWord(count: number): string {
  return `${count} ${plural(count, "lead", "leada", "leadova")}`;
}

async function loadLeads(supabase: Client, campaignId: number) {
  return fetchAll(
    (from, to) =>
      supabase
        .from("campaign_leads")
        .select(
          "id, email, contact_id, custom_fields, contacts(first_name, last_name, company, job_title, city, gender, vocative, deleted_at)",
        )
        .eq("campaign_id", campaignId)
        .eq("status", "active")
        .order("id")
        .range(from, to),
    MAX_LEADS,
  );
}

type Lead = Awaited<ReturnType<typeof loadLeads>>[number];

const EMPTY_CONTACT = {
  first_name: null,
  last_name: null,
  company: null,
  job_title: null,
  city: null,
};

// Greške zbog kojih kampanja ne sme da krene. Proverava ih i samo
// pokretanje (setCampaignStatus), ne samo prozor sa pregledom.
export async function launchBlockers(
  supabase: Client,
  campaign: CampaignRow,
  leads?: Lead[],
): Promise<{ issues: PreflightIssue[]; leads: Lead[]; required: string[] }> {
  const issues: PreflightIssue[] = [];

  const [{ data: steps }, { data: links }, active] = await Promise.all([
    supabase
      .from("campaign_steps")
      .select("position, variants")
      .eq("campaign_id", campaign.id)
      .order("position"),
    supabase
      .from("campaign_accounts")
      .select("email_accounts(status)")
      .eq("campaign_id", campaign.id),
    leads ?? loadLeads(supabase, campaign.id),
  ]);

  if (!steps?.length) issues.push({ title: "Niz nema nijedan korak." });
  if (!links?.some((l) => l.email_accounts?.status === "active")) {
    issues.push({
      title: "Nema ispravnog naloga za slanje.",
      detail: "Izaberi bar jedan u kartici Podešavanja.",
    });
  }
  if (active.length === 0) {
    issues.push({ title: "Kampanja nema nijednog leada u toku." });
  }

  // Polja koja tekst traži, a nemaju rezervnu vrednost ({{polje | tekst}})
  const required = new Set<string>();
  for (const step of steps ?? []) {
    for (const variant of step.variants) {
      for (const key of requiredPlaceholders(
        `${variant.subject}\n${variant.body}`,
      )) {
        required.add(key);
      }
    }
  }

  const known = new Set(BUILTIN_PLACEHOLDERS);
  for (const lead of active) {
    for (const key of Object.keys(lead.custom_fields ?? {})) known.add(key);
  }
  const unknown = [...required].filter((key) => !known.has(key));
  if (unknown.length > 0) {
    issues.push({
      title: `Nepoznata polja u tekstu: ${unknown.map((k) => `{{${k}}}`).join(", ")}`,
      detail:
        "Dodaj ih kao kolone u CSV ili im daj rezervnu vrednost: {{polje | tekst}}.",
    });
  }

  return { issues, leads: active, required: [...required] };
}

function fieldWarnings(leads: Lead[], required: string[]): PreflightIssue[] {
  const warnings: PreflightIssue[] = [];
  const contactKeys = new Set(CONTACT_PLACEHOLDERS);

  for (const key of required) {
    if (contactKeys.has(key)) {
      const empty = leads.filter(
        (lead) => !resolvePlaceholder(key, lead.contacts ?? EMPTY_CONTACT),
      );
      if (empty.length === 0) continue;
      warnings.push({
        title: `Prazno polje {{${key}}}: ${leadsWord(empty.length)}`,
        detail: `Na tom mestu u mejlu neće pisati ništa. Popuni kontakte ili dodaj rezervnu vrednost, npr. {{${key} | kolega}}.`,
        examples: empty.slice(0, EXAMPLES).map((lead) => lead.email),
      });
      continue;
    }

    if (BUILTIN_PLACEHOLDERS.includes(key)) continue;
    const missing = leads.filter((lead) => !lead.custom_fields?.[key]?.trim());
    // Kad ga nema nijedan lead, to je već prijavljeno kao nepoznato polje
    if (missing.length === 0 || missing.length === leads.length) continue;
    warnings.push({
      title: `Nemaju kolonu {{${key}}}: ${leadsWord(missing.length)}`,
      detail: `Njima mejl neće otići. Dodaj rezervnu vrednost ({{${key} | tekst}}) ili uvezi tu kolonu.`,
      examples: missing.slice(0, EXAMPLES).map((lead) => lead.email),
    });
  }
  return warnings;
}

function domainWarnings(domain: DomainAuth): PreflightIssue[] {
  const warnings: PreflightIssue[] = [];
  const name = domain.domain;

  if (domain.spf === "missing") {
    warnings.push({
      title: `${name}: nema SPF zapis`,
      detail:
        "Primaoci ne mogu da provere da server sme da šalje u ime ovog domena, pa mejlovi često završe u spamu. Zapis se dodaje u DNS-u domena.",
    });
  } else if (domain.spf === "invalid") {
    warnings.push({
      title: `${name}: ima više SPF zapisa`,
      detail:
        "Sme da postoji samo jedan; ovako važi kao da nema nijedan. Spoji ih u jedan zapis.",
    });
  }
  if (domain.dkim === "missing") {
    warnings.push({
      title: `${name}: DKIM potpis nije pronađen`,
      detail:
        "Provereni su samo uobičajeni nazivi ključa, pa je moguće da postoji pod drugim. Proveri u podešavanjima pošte (Google Workspace: Apps → Gmail → Authenticate email).",
    });
  }
  if (domain.dmarc === "missing") {
    warnings.push({
      title: `${name}: nema DMARC zapis`,
      detail: `Gmail i Yahoo ga traže od onih koji šalju mnogo mejlova. Za početak je dovoljno: TXT zapis _dmarc.${name} sa vrednošću „v=DMARC1; p=none”.`,
    });
  } else if (domain.dmarc === "invalid") {
    warnings.push({
      title: `${name}: ima više DMARC zapisa`,
      detail: "Sme da postoji samo jedan.",
    });
  }
  return warnings;
}

export async function runPreflight(
  supabase: Client,
  campaign: CampaignRow,
): Promise<Preflight> {
  const {
    issues: blockers,
    leads,
    required,
  } = await launchBlockers(supabase, campaign);
  const warnings: PreflightIssue[] = [];
  const passed: string[] = [];

  const [{ data: accountRows }, blocklist, { data: others }, statuses] =
    await Promise.all([
      supabase
        .from("campaign_accounts")
        .select("email_accounts(email, status)")
        .eq("campaign_id", campaign.id),
      loadBlocklist(supabase),
      supabase
        .from("campaigns")
        .select("id")
        .eq("project_id", campaign.project_id)
        .in("status", ["active", "paused"])
        .neq("id", campaign.id),
      getContactStatuses(
        supabase,
        campaign.project_id,
        leads.map((l) => l.contact_id),
      ),
    ]);

  // --- Prazna imena i polja
  const fields = fieldWarnings(leads, required);
  warnings.push(...fields);
  if (fields.length === 0 && leads.length > 0) {
    passed.push("Sva polja u tekstu su popunjena");
  }

  // --- Duplikati
  const byEmail = new Map<string, Lead[]>();
  for (const lead of leads) {
    const key = lead.email.toLowerCase();
    byEmail.set(key, [...(byEmail.get(key) ?? []), lead]);
  }
  const repeated = [...byEmail.entries()].filter(([, list]) => list.length > 1);
  if (repeated.length > 0) {
    warnings.push({
      title: `Ista adresa više puta u kampanji: ${repeated.length}`,
      detail: "Ti ljudi bi dobili isti mejl više puta. Ukloni višak leadova.",
      examples: repeated.slice(0, EXAMPLES).map(([email]) => email),
    });
  }

  const otherIds = (others ?? []).map((c) => c.id);
  let elsewhere: string[] = [];
  if (otherIds.length > 0 && leads.length > 0) {
    const rows = await fetchAll(
      (from, to) =>
        supabase
          .from("campaign_leads")
          .select("email")
          .in("campaign_id", otherIds)
          .in("status", ["active", "paused"])
          .order("id")
          .range(from, to),
      MAX_LEADS,
    );
    elsewhere = [...new Set(rows.map((row) => row.email.toLowerCase()))].filter(
      (email) => byEmail.has(email),
    );
  }
  if (elsewhere.length > 0) {
    warnings.push({
      title: `Već su u drugoj kampanji u toku: ${leadsWord(elsewhere.length)}`,
      detail: "Dobijaće mejlove iz obe kampanje u isto vreme.",
      examples: elsewhere.slice(0, EXAMPLES),
    });
  }
  if (repeated.length === 0 && elsewhere.length === 0 && leads.length > 0) {
    passed.push("Nema duplikata");
  }

  // --- Oni kojima mejl svakako neće otići
  const blocked = leads.filter((lead) => blocklist.has(lead.email));
  if (blocked.length > 0) {
    warnings.push({
      title: `Blokirane adrese: ${leadsWord(blocked.length)}`,
      detail: "Odjavili su se ili adresa ne prima poštu. Biće preskočeni.",
      examples: blocked.slice(0, EXAMPLES).map((lead) => lead.email),
    });
  } else if (leads.length > 0) {
    passed.push("Nijedna adresa nije blokirana");
  }

  const closed = leads.filter((lead) => {
    const status = statuses.get(lead.contact_id)?.communication_status;
    if (!status || !CLOSED_CONTACT_STATUSES.has(status)) return false;
    return campaign.stop_on_reply || status !== "Dobijen odgovor";
  });
  if (closed.length > 0) {
    warnings.push({
      title: `Kontakt već ima ishod u CRM-u: ${leadsWord(closed.length)}`,
      detail:
        "Status im je npr. „Dobijen odgovor”, „Prihvaćeno” ili „Odbijeno”, pa će biti preskočeni.",
      examples: closed.slice(0, EXAMPLES).map((lead) => lead.email),
    });
  }

  const deleted = leads.filter((lead) => lead.contacts?.deleted_at);
  if (deleted.length > 0) {
    warnings.push({
      title: `Kontakt je u korpi: ${leadsWord(deleted.length)}`,
      detail: "Biće pauzirani umesto da dobiju mejl.",
      examples: deleted.slice(0, EXAMPLES).map((lead) => lead.email),
    });
  }

  // --- Domeni sa kojih se šalje
  const domains = [
    ...new Set(
      (accountRows ?? [])
        .map((row) => row.email_accounts)
        .filter((a) => a?.status === "active")
        .map((a) => a!.email.split("@")[1]?.toLowerCase())
        .filter((d): d is string => !!d),
    ),
  ].slice(0, 10);
  for (const domain of await Promise.all(domains.map(checkDomainAuth))) {
    const found = domainWarnings(domain);
    warnings.push(...found);
    const unknown = [domain.spf, domain.dkim, domain.dmarc].includes("unknown");
    if (unknown) {
      warnings.push({
        title: `${domain.domain}: DNS trenutno ne odgovara`,
        detail: "SPF, DKIM i DMARC nisu mogli da se provere. Probaj ponovo.",
      });
    } else if (found.length === 0) {
      passed.push(`${domain.domain}: SPF, DKIM i DMARC su podešeni`);
    }
  }

  return { blockers, warnings, passed, activeLeads: leads.length };
}
