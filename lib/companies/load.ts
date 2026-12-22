import "server-only";

import type {
  CommunicationStatus,
  Database,
  Currency,
  PartnershipStage,
} from "@/lib/database.types";
import { companyKey, contactDuplicates, groupBy } from "./duplicates";
import { matchesSearch } from "@/lib/search-text";
import { chunks, fetchAll } from "@/lib/supabase/fetch-all";
import type { SupabaseClient } from "@supabase/supabase-js";

type Client = SupabaseClient<Database>;

export type BoardCard = {
  companyId: number;
  name: string;
  stage: PartnershipStage;
  value: number | null;
  currency: Currency;
  notes: string | null;
  contacts: number;
  updatedAt: string;
};

// Broj aktivnih kontakata po firmi
async function contactCounts(
  supabase: Client,
  companyIds?: number[],
): Promise<Map<number, number>> {
  const load = (ids?: number[]) =>
    fetchAll((from, to) => {
      let query = supabase
        .from("contacts")
        .select("company_id")
        .is("deleted_at", null)
        .not("company_id", "is", null);
      if (ids) query = query.in("company_id", ids);
      return query.order("id").range(from, to);
    });
  const rows = companyIds
    ? (await Promise.all(chunks(companyIds).map((part) => load(part)))).flat()
    : await load();

  const counts = new Map<number, number>();
  for (const { company_id: id } of rows) {
    if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export async function loadBoard(
  supabase: Client,
  projectId: number,
): Promise<BoardCard[]> {
  const rows = await fetchAll((from, to) =>
    supabase
      .from("partnerships")
      .select(
        "company_id, stage, value, currency, notes, updated_at, companies!inner(name)",
      )
      .eq("project_id", projectId)
      .order("updated_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  const counts = await contactCounts(
    supabase,
    rows.map((row) => row.company_id),
  );

  return rows.map((row) => ({
    companyId: row.company_id,
    name: row.companies.name,
    stage: row.stage,
    value: row.value === null ? null : Number(row.value),
    currency: row.currency,
    notes: row.notes,
    contacts: counts.get(row.company_id) ?? 0,
    updatedAt: row.updated_at,
  }));
}

export type CompanyListItem = {
  id: number;
  name: string;
  city: string | null;
  contacts: number;
  stage: PartnershipStage | null;
  value: number | null;
  currency: Currency;
};

// Spisak firmi. Filtrira se ovde, a ne u bazi: pretraga prašta kvačice, a
// firmi ima najviše nekoliko hiljada.
export async function loadCompanies(
  supabase: Client,
  projectId: number,
  search: string,
): Promise<CompanyListItem[]> {
  const [companies, counts, partnerships] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from("companies")
        .select("id, name, city")
        .order("id")
        .range(from, to),
    ),
    contactCounts(supabase),
    fetchAll((from, to) =>
      supabase
        .from("partnerships")
        .select("company_id, stage, value, currency")
        .eq("project_id", projectId)
        .order("id")
        .range(from, to),
    ),
  ]);
  const byCompany = new Map(partnerships.map((row) => [row.company_id, row]));
  const collator = new Intl.Collator("sr-Latn");

  return companies
    .filter(
      (company) =>
        // Firma bez kontakata i bez partnerstva je samo trag starog naziva
        ((counts.get(company.id) ?? 0) > 0 || byCompany.has(company.id)) &&
        matchesSearch([company.name, company.city], search),
    )
    .map((company) => {
      const partnership = byCompany.get(company.id);
      return {
        ...company,
        contacts: counts.get(company.id) ?? 0,
        stage: partnership?.stage ?? null,
        value:
          partnership?.value === null || partnership?.value === undefined
            ? null
            : Number(partnership.value),
        currency: partnership?.currency ?? ("EUR" as const),
      };
    })
    .sort((a, b) => collator.compare(a.name, b.name));
}

export type DuplicateItem = {
  id: number;
  title: string;
  detail: string;
  href: string;
  // Koliko podataka nosi; zapis sa najviše podataka se nudi kao glavni
  weight: number;
};

export async function loadDuplicates(supabase: Client): Promise<{
  companies: DuplicateItem[][];
  contacts: DuplicateItem[][];
}> {
  const [companies, contacts] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from("companies")
        .select("id, name, city, website, notes")
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("contacts")
        .select(
          "id, first_name, last_name, company, company_id, job_title, email, phone, mobile_phone, city, notes",
        )
        .is("deleted_at", null)
        .order("id")
        .range(from, to),
    ),
  ]);

  const counts = new Map<number, number>();
  for (const { company_id: id } of contacts) {
    if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const heaviest = (a: DuplicateItem, b: DuplicateItem) =>
    b.weight - a.weight || a.id - b.id;

  return {
    companies: groupBy(
      companies.filter((company) => counts.has(company.id)),
      (company) => companyKey(company.name),
    ).map((group) =>
      group
        .map((company) => ({
          id: company.id,
          title: company.name,
          detail: [`kontakata: ${counts.get(company.id) ?? 0}`, company.city]
            .filter(Boolean)
            .join(" · "),
          href: `/firme/${encodeURIComponent(company.name)}`,
          weight: counts.get(company.id) ?? 0,
        }))
        .sort(heaviest),
    ),
    contacts: contactDuplicates(contacts).map((group) =>
      group
        .map((contact) => ({
          id: contact.id,
          title:
            [contact.first_name, contact.last_name].filter(Boolean).join(" ") ||
            contact.email ||
            "Bez imena",
          detail: [
            contact.company,
            contact.job_title,
            contact.email,
            contact.mobile_phone || contact.phone,
          ]
            .filter(Boolean)
            .join(" · "),
          href: `/contacts/${contact.id}`,
          weight: [
            contact.first_name,
            contact.last_name,
            contact.company,
            contact.job_title,
            contact.email,
            contact.phone,
            contact.mobile_phone,
            contact.city,
            contact.notes,
          ].filter(Boolean).length,
        }))
        .sort(heaviest),
    ),
  };
}

// Dokle je firma stigla, sudeći po statusima njenih kontakata. null = niko
// još nije kontaktiran, pa firma ne ide na tablu.
export function stageFromStatuses(
  statuses: (CommunicationStatus | null)[],
): PartnershipStage | null {
  const has = (...values: CommunicationStatus[]) =>
    statuses.some((status) => status !== null && values.includes(status));
  if (has("Prihvaćeno")) return "won";
  if (has("Dobijen odgovor", "Na čekanju")) return "negotiation";
  // Jedan kontakt je odbio, a drugi još nije odgovorio: nije gotovo
  if (has("Poslato", "Poslati follow up", "Poslat follow up")) {
    return "contacted";
  }
  if (has("Odbijeno")) return "lost";
  return null;
}
