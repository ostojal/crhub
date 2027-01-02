import { EMAIL_LIMIT, loadEmails } from "@/lib/screens/emails";
import { PageRefresh } from "@/components/page-refresh";
import { EmailsList } from "@/components/email/emails-list";
import { FollowUpSections } from "@/components/email/follow-up-section";
import { GmailConnectionCard } from "@/components/email/gmail-connection-card";
import { SignatureCard } from "@/components/email/signature-card";
import { requireRole } from "@/lib/dal";
import { requireActiveProject } from "@/lib/projects";
import { Suspense } from "react";

export default async function EmailsPage() {
  const me = await requireRole("admin", "editor", "user");
  const project = await requireActiveProject();

  const { connection, signature, emails, queue, tags, error } =
    await loadEmails(me, project);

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
          <GmailConnectionCard connection={connection} />
        </Suspense>
        <SignatureCard signature={signature} />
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
          <EmailsList emails={emails} />
          {emails.length === EMAIL_LIMIT && (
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
