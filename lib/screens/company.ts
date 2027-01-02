import "server-only";

import { findBlocked } from "@/lib/campaigns/blocklist";
import { stageFromStatuses } from "@/lib/companies/load";
import { NOT_NOTE_FILTER } from "@/lib/constants";
import type { CommunicationStatus } from "@/lib/database.types";
import { getPendingEmailContactIds } from "@/lib/email/status";
import { getInterestTags } from "@/lib/interest-tags";
import type { Project } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { getTeamNames } from "@/lib/team";
import { escapeLike } from "@/lib/validate";
import { cache } from "react";

// Naziv u adresi se poredi bez obzira na velika slova i razmake na krajevima,
// isto kao u bazi
export const findCompany = cache(async (raw: string) => {
  const name = raw.trim();
  if (!name) return null;
  const { data } = await createClient()
    .from("companies")
    .select("id, name, website, city, notes")
    .ilike("name", escapeLike(name))
    .limit(1)
    .maybeSingle();
  return data;
});

type Company = NonNullable<Awaited<ReturnType<typeof findCompany>>>;

// Firma na jednom projektu: partnerstvo, kontakti i istorija izmena
export async function loadCompany(company: Company, project: Project) {
  const supabase = createClient();
  const [{ data, error }, { data: partnership }, { data: audit }, names, tags] =
    await Promise.all([
      // Status, dodela i istorija se čitaju samo za aktivan projekat
      supabase
        .from("contacts")
        .select(
          "id, first_name, last_name, job_title, email, phone, mobile_phone, city, contact_status(communication_status, interest_tag, updated_at), assignments(users(full_name, email)), interactions(count)",
        )
        .eq("company_id", company.id)
        .is("deleted_at", null)
        .eq("contact_status.project_id", project.id)
        .eq("assignments.project_id", project.id)
        .eq("interactions.project_id", project.id)
        // Beleške se ne broje u "Kontaktiran"
        .or(NOT_NOTE_FILTER, { referencedTable: "interactions" })
        .order("updated_at", {
          referencedTable: "contact_status",
          ascending: false,
        })
        .order("last_name")
        .order("first_name")
        .order("id"),
      supabase
        .from("partnerships")
        .select("stage, value, currency, notes")
        .eq("project_id", project.id)
        .eq("company_id", company.id)
        .maybeSingle(),
      supabase
        .from("audit_log")
        .select("id, action, actor, subject, details, created_at, contact_id")
        .eq("company_id", company.id)
        .or(`project_id.is.null,project_id.eq.${project.id}`)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(20),
      getTeamNames(supabase),
      getInterestTags(),
    ]);
  if (error) throw new Error(error.message);

  const contacts = data.map((contact) => {
    const count = contact.interactions[0] as unknown as
      { count: number } | undefined;
    return {
      ...contact,
      name:
        [contact.first_name, contact.last_name].filter(Boolean).join(" ") ||
        contact.email ||
        "Bez imena",
      status: (contact.contact_status[0]?.communication_status ??
        null) as CommunicationStatus | null,
      tag: tags.find(
        (tag) => tag.value === contact.contact_status[0]?.interest_tag,
      ),
      assignee:
        contact.assignments[0]?.users?.full_name ||
        contact.assignments[0]?.users?.email ||
        null,
      interactionCount: count?.count ?? 0,
    };
  });

  const [pendingEmail, blocked] = await Promise.all([
    getPendingEmailContactIds(
      supabase,
      project.id,
      contacts.map((contact) => contact.id),
    ),
    findBlocked(
      supabase,
      contacts.map((contact) => contact.email),
    ),
  ]);
  const contacted = contacts.filter((c) => c.interactionCount > 0).length;
  const suggested = stageFromStatuses(contacts.map((c) => c.status));
  const value = partnership?.value == null ? null : Number(partnership.value);

  return {
    company,
    partnership: partnership && { ...partnership, value },
    contacts,
    pendingEmail,
    blocked,
    contacted,
    suggested,
    audit: audit ?? [],
    names,
  };
}
