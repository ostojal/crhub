import "server-only";

import type { EmailListItem } from "@/components/email/emails-list";
import type { CurrentUser } from "@/lib/dal";
import type { EmailStatus } from "@/lib/database.types";
import { getFollowUpQueue } from "@/lib/follow-up";
import { getInterestTags } from "@/lib/interest-tags";
import type { Project } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";

export const EMAIL_LIMIT = 100;

// Strana Mejlovi: Gmail veza, potpis, podsetnici i sopstveni mejlovi
export async function loadEmails(me: CurrentUser, project: Project) {
  const supabase = createClient();

  const [
    { data: connection },
    { data: profile },
    { data: emails, error },
    queue,
    tags,
  ] = await Promise.all([
    supabase
      .from("google_tokens")
      .select("google_email, status")
      .eq("user_id", me.id)
      .maybeSingle(),
    supabase
      .from("users")
      .select("email_signature")
      .eq("id", me.id)
      .maybeSingle(),
    supabase
      .from("emails")
      .select(
        "id, contact_id, to_email, subject, status, scheduled_at, sent_at, error, contacts(first_name, last_name)",
      )
      .eq("project_id", project.id)
      .eq("user_id", me.id)
      // Mejlovi kampanja i odgovori iz Inbox-a imaju svoje stranice
      .is("campaign_id", null)
      .is("account_id", null)
      .order("created_at", { ascending: false })
      .limit(EMAIL_LIMIT),
    getFollowUpQueue(me, project.id),
    getInterestTags(),
  ]);

  const items: EmailListItem[] = (emails ?? []).map((email) => ({
    id: email.id,
    contact_id: email.contact_id,
    to_email: email.to_email,
    subject: email.subject,
    status: email.status as EmailStatus,
    scheduled_at: email.scheduled_at,
    sent_at: email.sent_at,
    error: email.error,
    contactName:
      [email.contacts?.first_name, email.contacts?.last_name]
        .filter(Boolean)
        .join(" ") || null,
  }));

  // Zakazani idu na vrh (najbliži prvi) — to je jedino što se još može menjati
  const sorted = [
    ...items
      .filter((email) => email.status === "scheduled")
      .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)),
    ...items.filter((email) => email.status !== "scheduled"),
  ];

  return {
    connection: connection ?? null,
    signature: profile?.email_signature ?? null,
    emails: sorted,
    queue,
    tags,
    error,
  };
}
