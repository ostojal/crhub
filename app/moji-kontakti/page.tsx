import { PageRefresh } from "@/components/page-refresh";
import {
  MyContactsView,
  type MyContact,
} from "@/components/my-contacts/my-contacts-view";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { getContactStatuses } from "@/lib/contact-status";
import { requireRole } from "@/lib/dal";
import { getPendingEmailContactIds } from "@/lib/email/status";
import { getInterestTags } from "@/lib/interest-tags";
import { requireActiveProject } from "@/lib/projects";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Moji kontakti" };

export default async function MyContactsPage() {
  const me = await requireRole("user");
  const project = await requireActiveProject();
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
      .eq("user_id", me.id)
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

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="mb-1 text-xl font-semibold text-foreground">
            Moji kontakti
          </h1>
          <p className="text-sm text-foreground/60">
            Kontakti koji su ti dodeljeni na projektu {project.name}. Klikni na
            ime za detalje i istoriju, ili odmah pošalji mejl.
          </p>
        </div>
        <PageRefresh />
      </div>

      <MyContactsView contacts={contacts} tags={tags} />
    </div>
  );
}
