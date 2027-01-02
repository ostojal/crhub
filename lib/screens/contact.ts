import "server-only";

import type { ContactEmailItem } from "@/components/email/contact-emails-list";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { getContactCategories } from "@/lib/categories";
import type { CurrentUser } from "@/lib/dal";
import type { EmailStatus } from "@/lib/database.types";
import { PENDING_EMAIL_STATUSES } from "@/lib/email/status";
import { getInterestTags } from "@/lib/interest-tags";
import type { Project } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { loadTasks } from "@/lib/tasks";
import { getTeam, getTeamNames } from "@/lib/team";

// Sve sa strane jednog kontakta. Provera pristupa i podaci idu istim kruženjem
// do baze, zato pristup stiže kao obećanje; null = kontakt ne postoji ili
// pristupa nema.
export async function loadContactDetail(
  access: Promise<CurrentUser | null>,
  project: Project,
  contactId: number,
) {
  const supabase = createClient();

  const [
    me,
    { data: contact },
    { data: interactions },
    { data: emails },
    tasks,
    { data: audit },
    names,
  ] = await Promise.all([
    access,
    supabase
      .from("contacts")
      .select(
        "*, contact_status(communication_status, interest_tag, updated_at), assignments(assigned_at, users(id, full_name, email))",
      )
      .eq("id", contactId)
      .eq("contact_status.project_id", project.id)
      .eq("assignments.project_id", project.id)
      .order("updated_at", {
        referencedTable: "contact_status",
        ascending: false,
      })
      .maybeSingle(),
    supabase
      .from("interactions")
      .select("id, user_id, type, notes, created_at, users(full_name, email)")
      .eq("project_id", project.id)
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false })
      .limit(100),
    // Samo zaglavlja; telo mejla se učitava na klik (getEmailDetails)
    supabase
      .from("emails")
      .select(
        "id, user_id, subject, status, error, scheduled_at, sent_at, users(full_name, email)",
      )
      .eq("project_id", project.id)
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false })
      .limit(50),
    loadTasks(supabase, { projectId: project.id, contactId }),
    // Izmene na ovom projektu i one koje važe svuda (podaci kontakta)
    supabase
      .from("audit_log")
      .select("id, action, actor, subject, details, created_at, contact_id")
      .eq("contact_id", contactId)
      .or(`project_id.is.null,project_id.eq.${project.id}`)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(30),
    getTeamNames(supabase),
  ]);

  if (!me || !contact) return null;
  // Kontakt iz korpe otvara samo admin, koji može i da ga vrati
  if (contact.deleted_at && me.role !== "admin") return null;

  const [blockedMap, team, categories, tags] = await Promise.all([
    findBlocked(supabase, [contact.email]),
    me.role === "user" ? [] : getTeam(supabase),
    getContactCategories(),
    getInterestTags(),
  ]);
  const blocked = [...blockedMap.values()][0] ?? null;

  const name =
    [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "—";
  const status = contact.contact_status[0] ?? null;

  // Zakazan mejl je već pomerio status na "Poslato"; dok ne ode, piše
  // "Zakazano"
  const hasPendingEmail = (emails ?? []).some((email) =>
    (PENDING_EMAIL_STATUSES as readonly string[]).includes(email.status),
  );
  const assignment = contact.assignments[0] ?? null;
  const assigneeName =
    assignment?.users?.full_name || assignment?.users?.email || null;

  const emailItems: ContactEmailItem[] = (emails ?? []).map((email) => ({
    id: email.id,
    subject: email.subject,
    status: email.status as EmailStatus,
    scheduled_at: email.scheduled_at,
    sent_at: email.sent_at,
    error: email.error,
    senderName: email.users?.full_name || email.users?.email || "—",
    // Isto pravilo koje primenjuje getEmailDetails — bez ovoga bi dugme
    // "Prikaži" stajalo i na tuđim mejlovima, samo da vrati grešku
    canOpen: me.role === "admin" || email.user_id === me.id,
  }));

  return {
    me,
    contact,
    name,
    status,
    hasPendingEmail,
    assigneeName,
    blocked,
    interactions: interactions ?? [],
    emails: emailItems,
    tasks,
    audit: audit ?? [],
    names,
    team,
    categories,
    tags,
  };
}
