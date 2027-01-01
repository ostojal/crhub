import { PageRefresh } from "@/components/page-refresh";
import { EmailsList, type EmailListItem } from "@/components/email/emails-list";
import { FollowUpSections } from "@/components/email/follow-up-section";
import { GmailConnectionCard } from "@/components/email/gmail-connection-card";
import { SignatureCard } from "@/components/email/signature-card";
import type { EmailStatus } from "@/lib/constants";
import { requireRole } from "@/lib/dal";
import { getFollowUpQueue } from "@/lib/follow-up";
import { getInterestTags } from "@/lib/interest-tags";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { Suspense } from "react";

const EMAIL_LIMIT = 100;

export default async function EmailsPage() {
  const me = await requireRole("admin", "editor", "user");
  const project = await requireActiveProject();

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

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="mb-1 text-xl font-semibold text-foreground">
            Mejlovi
          </h1>
          <p className="text-sm text-foreground/60">
            Mejlovi poslati ili zakazani iz aplikacije za projekat{" "}
            {project.name}.
          </p>
        </div>
        <PageRefresh auto />
      </div>

      <div className="mb-6 space-y-3">
        <Suspense fallback={null}>
          <GmailConnectionCard connection={connection ?? null} />
        </Suspense>
        <SignatureCard signature={profile?.email_signature ?? null} />
      </div>

      <FollowUpSections
        queue={queue}
        tags={tags}
        canCreateTag={me.role === "admin"}
      />

      {error ? (
        <p className="text-sm text-red-500">
          Greška pri učitavanju mejlova: {error.message}
        </p>
      ) : (
        <>
          <EmailsList emails={sorted} />
          {items.length === EMAIL_LIMIT && (
            <p className="mt-3 text-center text-sm text-muted-foreground">
              Prikazano je poslednjih {EMAIL_LIMIT}. Stariji mejlovi su na
              stranici svakog kontakta.
            </p>
          )}
        </>
      )}
    </div>
  );
}
