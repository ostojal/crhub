import { BackLink } from "@/components/back-link";
import { ContactAdminActions } from "@/components/contacts/contact-admin-actions";
import { getContactCategories } from "@/lib/categories";
import { CategoryBadge } from "@/components/category-badge";
import { CopyButton } from "@/components/copy-button";
import { ContactButtons } from "@/components/email/contact-buttons";
import {
  ContactEmailsList,
  type ContactEmailItem,
} from "@/components/email/contact-emails-list";
import { InteractionsList } from "@/components/interactions/interactions-list";
import { AuditList } from "@/components/audit/audit-list";
import { BlockedBadge, blockedText } from "@/components/contacts/blocked-badge";
import { DeletedBanner } from "@/components/contacts/deleted-banner";
import { LabelPicker } from "@/components/contacts/label-picker";
import { StatusPicker } from "@/components/contacts/status-picker";
import { StatusBadge } from "@/components/status-badge";
import { TaskList } from "@/components/tasks/task-list";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { EmailStatus } from "@/lib/constants";
import { backLabel, safeBackPath } from "@/lib/back-link";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { getCurrentUser, requireContactAccess } from "@/lib/dal";
import { formatDate, formatDateTime, isoDay } from "@/lib/dates";
import { PENDING_EMAIL_STATUSES } from "@/lib/email/status";
import { formatPhoneNumber, phoneHref } from "@/lib/format";
import { getInterestTags } from "@/lib/interest-tags";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { loadTasks } from "@/lib/tasks";
import { getTeam, getTeamNames } from "@/lib/team";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function ContactDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { id: rawId } = await params;
  const contactId = Number(rawId);
  if (!Number.isInteger(contactId) || contactId <= 0) notFound();

  const supabase = createClient();

  // Korisnika niže traži requireContactAccess; upit kreće zajedno sa projektom
  void getCurrentUser();

  // Kontakt je zajednički za sve projekte, ali dodela, status, istorija i
  // mejlovi se prikazuju samo za aktivan projekat
  const project = await requireActiveProject();

  // Provera pristupa i podaci idu istim kruženjem do baze — svi znaju
  // contactId. Kad pristupa nema, requireContactAccess preusmerava i render
  // nikad ne stigne do dohvaćenih redova.
  const [
    me,
    { data: contact },
    { data: interactions },
    { data: emails },
    tasks,
    { data: audit },
    names,
  ] = await Promise.all([
    requireContactAccess(contactId, project.id),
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

  if (!contact) notFound();
  // Kontakt iz korpe otvara samo admin, koji može i da ga vrati
  if (contact.deleted_at && me.role !== "admin") notFound();

  const [blockedMap, team, categories, tags] = await Promise.all([
    findBlocked(supabase, [contact.email]),
    me.role === "user" ? [] : getTeam(supabase),
    getContactCategories(),
    getInterestTags(),
  ]);
  const canCreateTag = me.role === "admin";
  const blocked = [...blockedMap.values()][0] ?? null;

  const name =
    [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "—";
  const status = contact.contact_status[0] ?? null;
  const interest = tags.find((tag) => tag.value === status?.interest_tag);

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

  // Bez `from` (veza iz mejla, obeleživač) vraća na listu kontakata
  const backHref =
    safeBackPath((await searchParams).from) ??
    (me.role === "user" ? "/moji-kontakti" : "/contacts");

  // Broj telefona je i link za poziv
  const phoneField = (label: string, phone: string | null) => {
    const href = phoneHref(phone);
    return {
      label,
      value: href ? (
        <a href={href} className="underline-offset-4 hover:underline">
          {formatPhoneNumber(phone)}
        </a>
      ) : (
        formatPhoneNumber(phone)
      ),
      copy: phone ?? undefined,
    };
  };

  const fields: { label: string; value: React.ReactNode; copy?: string }[] = [
    {
      label: "Kompanija",
      value:
        contact.company && me.role !== "user" ? (
          <Link
            href={`/firme/${encodeURIComponent(contact.company)}`}
            className="underline-offset-4 hover:underline"
          >
            {contact.company}
          </Link>
        ) : (
          contact.company
        ),
    },
    { label: "Pozicija", value: contact.job_title },
    { label: "Grad", value: contact.city },
    { label: "Email", value: contact.email, copy: contact.email ?? undefined },
    phoneField("Telefon", contact.phone),
    phoneField("Mobilni", contact.mobile_phone),
    {
      label: "Dodat",
      value: formatDate(contact.created_at),
    },
    { label: "Dodeljeno", value: assigneeName },
  ];

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:py-8">
      <BackLink href={backHref} label={backLabel(backHref)} />

      {contact.deleted_at && (
        <DeletedBanner
          contactId={contact.id}
          text={`Kontakt je u korpi od ${formatDateTime(contact.deleted_at)}${
            contact.deleted_by
              ? ` (${names[contact.deleted_by.toLowerCase()] ?? contact.deleted_by})`
              : ""
          }.`}
        />
      )}

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold break-words text-foreground">
            {name}
          </h1>
          <p className="mt-1 text-sm text-foreground/60">
            {[contact.job_title, contact.company].filter(Boolean).join(" · ")}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge variant="outline">{project.name}</Badge>
            {/* Status menjaju admin i urednik (kao "Promeni status") */}
            {me.role !== "user" ? (
              <StatusPicker
                contactId={contact.id}
                status={status?.communication_status}
                pending={hasPendingEmail}
              />
            ) : (
              <StatusBadge
                status={status?.communication_status}
                pending={hasPendingEmail}
              />
            )}
            {me.role !== "user" ? (
              <LabelPicker
                kind="tag"
                contactIds={[contact.id]}
                value={status?.interest_tag}
                options={tags}
                canCreate={canCreateTag}
              />
            ) : (
              interest && <CategoryBadge category={interest} />
            )}
            <BlockedBadge reason={blocked?.reason} />
          </div>
          {blocked && (
            <p className="mt-2 text-sm text-red-700 dark:text-red-400">
              {blockedText(blocked.reason).title} (od{" "}
              {formatDate(blocked.since)})
            </p>
          )}
        </div>

        <div
          className={cn(
            "flex flex-wrap gap-2 max-sm:w-full",
            contact.deleted_at && "hidden",
          )}
        >
          {me.role !== "user" && (
            <ContactAdminActions
              contact={{
                id: contact.id,
                first_name: contact.first_name,
                last_name: contact.last_name,
                company: contact.company,
                job_title: contact.job_title,
                email: contact.email,
                phone: contact.phone,
                mobile_phone: contact.mobile_phone,
                city: contact.city,
                category: contact.category,
                notes: contact.notes,
                gender: contact.gender,
                vocative: contact.vocative,
              }}
              contactName={name}
              currentStatus={status?.communication_status ?? null}
              currentTag={status?.interest_tag ?? null}
              canEditContact={me.role === "admin"}
              categories={categories}
              tags={tags}
            />
          )}
          <ContactButtons
            contactId={contact.id}
            contactName={name}
            contactEmail={contact.email}
            tags={tags}
            canCreateTag={canCreateTag}
          />
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Podaci</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-3 text-sm">
              {fields.map((field) => (
                <div
                  key={field.label}
                  className="flex items-baseline justify-between gap-4"
                >
                  <dt className="shrink-0 text-muted-foreground">
                    {field.label}
                  </dt>
                  <dd className="flex min-w-0 items-center justify-end gap-1 text-right">
                    <span className="min-w-0 break-words">
                      {field.value || (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </span>
                    {field.copy && (
                      <CopyButton value={field.copy} label={field.label} />
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <Card className="md:order-first md:col-span-2">
          <CardHeader>
            <CardTitle>Beleška</CardTitle>
          </CardHeader>
          <CardContent>
            {contact.notes ? (
              <p className="text-sm break-words whitespace-pre-wrap">
                {contact.notes}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {me.role === "admin"
                  ? "Nema beleške. Dodaje se kroz „Izmeni podatke” ili iz menija reda u tabeli kontakata."
                  : "Nema beleške."}
              </p>
            )}
          </CardContent>
        </Card>

        {!contact.deleted_at && (
          <Card>
            <CardHeader>
              <CardTitle>Zadaci</CardTitle>
            </CardHeader>
            <CardContent>
              <TaskList
                open={tasks.open}
                done={tasks.done}
                today={isoDay()}
                meId={me.id}
                team={team}
                contact={{ id: contact.id, name }}
                showAssignee
                emptyText="Nema otvorenih zadataka za ovaj kontakt."
              />
            </CardContent>
          </Card>
        )}

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Istorija kontaktiranja</CardTitle>
          </CardHeader>
          <CardContent>
            {/* Isto pravilo koje primenjuju same akcije: admin sve, ostali
                samo svoje unose */}
            <InteractionsList
              interactions={interactions ?? []}
              canEditId={me.role === "admin" ? "all" : me.id}
            />
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Mejlovi</CardTitle>
          </CardHeader>
          <CardContent>
            <ContactEmailsList emails={emailItems} />
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Istorija izmena</CardTitle>
          </CardHeader>
          <CardContent>
            <AuditList entries={audit ?? []} names={names} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
