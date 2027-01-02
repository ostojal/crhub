import "server-only";

import type { MyContact } from "@/components/my-contacts/my-contacts-view";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { getContactStatuses } from "@/lib/contact-status";
import { getPendingEmailContactIds } from "@/lib/email/status";
import { getInterestTags } from "@/lib/interest-tags";
import type { Project } from "@/lib/projects";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";

// Kontakti dodeljeni jednom korisniku na projektu
export async function loadMyContacts(userId: number, project: Project) {
  const supabase = createClient();

  // Učitavaju se svi: tek tako već kontaktirani mogu da odu na dno cele
  // liste, a ne samo tekuće strane. Dodele važe po projektu.
  const assignments = await fetchAll((from, to) =>
    supabase
      .from("assignments")
      .select(
        "assigned_at, contacts!inner(id, first_name, last_name, company, job_title, email, phone, mobile_phone, city, notes)",
      )
      .eq("project_id", project.id)
      .eq("user_id", userId)
      .is("contacts.deleted_at", null)
      .order("id")
      .range(from, to),
  );

  const ids = assignments.map((row) => row.contacts.id);
  const [statuses, pending, blocked, tags] = await Promise.all([
    getContactStatuses(supabase, project.id, ids),
    getPendingEmailContactIds(supabase, project.id, ids),
    findBlocked(
      supabase,
      assignments.map((row) => row.contacts.email),
    ),
    getInterestTags(),
  ]);

  const contacts: MyContact[] = assignments.map(
    ({ contacts: contact, assigned_at }) => {
      const status = statuses.get(contact.id);
      const address = contact.email?.trim().toLowerCase() ?? "";
      return {
        ...contact,
        assigned_at,
        status: status?.communication_status ?? null,
        interest_tag: status?.interest_tag ?? null,
        email_pending: pending.has(contact.id),
        email_blocked: blocked.get(address)?.reason ?? null,
      };
    },
  );

  return { contacts, tags };
}
