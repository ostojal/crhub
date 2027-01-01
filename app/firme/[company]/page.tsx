import { ContactLink } from "@/components/contact-link";
import { AuditList } from "@/components/audit/audit-list";
import { CategoryBadge } from "@/components/category-badge";
import { CompanyActions } from "@/components/companies/company-actions";
import { StageBadge } from "@/components/companies/stage-badge";
import { BlockedBadge } from "@/components/contacts/blocked-badge";
import { CopyButton } from "@/components/copy-button";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { stageFromStatuses } from "@/lib/companies/load";
import { formatMoney, STAGE_LABELS } from "@/lib/companies/stages";
import { NOT_NOTE_FILTER } from "@/lib/constants";
import { requireRole } from "@/lib/dal";
import { plural } from "@/lib/dates";
import type { CommunicationStatus } from "@/lib/database.types";
import { getPendingEmailContactIds } from "@/lib/email/status";
import { formatPhoneNumber, phoneHref } from "@/lib/format";
import { getInterestTags } from "@/lib/interest-tags";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { getTeamNames } from "@/lib/team";
import { escapeLike } from "@/lib/validate";
import { ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

function companyName(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    // Ručno otkucan "%" u adresi
    return raw.trim();
  }
}

// Naziv u adresi se poredi bez obzira na velika slova i razmake na krajevima,
// isto kao u bazi
const findCompany = cache(async (raw: string) => {
  const name = companyName(raw);
  if (!name) return null;
  const { data } = await createClient()
    .from("companies")
    .select("id, name, website, city, notes")
    .ilike("name", escapeLike(name))
    .limit(1)
    .maybeSingle();
  return data;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ company: string }>;
}): Promise<Metadata> {
  return { title: companyName((await params).company) };
}

export default async function CompanyPage({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company: rawName } = await params;
  // Firma ne zavisi od korisnika i projekta, pa se učitava uz njih
  void findCompany(rawName);
  const me = await requireRole("admin", "editor");
  const project = await requireActiveProject();
  const company = await findCompany(rawName);
  if (!company) notFound();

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

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:py-8">
      <Link
        href="/firme"
        className="mb-4 inline-flex items-center gap-1 text-sm text-foreground/60 hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        Firme
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold break-words text-foreground">
            {company.name}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground/60">
            {company.city && <span>{company.city}</span>}
            {company.website && (
              <a
                href={company.website}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 break-all underline-offset-4 hover:underline"
              >
                {new URL(company.website).hostname}
                <ExternalLinkIcon className="size-3.5" aria-hidden />
              </a>
            )}
            <span>
              kontaktirano {contacted} od {contacts.length}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="outline">{project.name}</Badge>
            {partnership ? (
              <StageBadge stage={partnership.stage} />
            ) : (
              <span className="text-muted-foreground">
                Nije na tabli partnerstava
                {suggested &&
                  `. Po statusu kontakata: ${STAGE_LABELS[suggested]}`}
              </span>
            )}
            {value !== null && partnership && (
              <span className="text-base font-semibold tabular-nums">
                {formatMoney(value, partnership.currency)}
              </span>
            )}
          </div>
        </div>
        <CompanyActions
          projectId={project.id}
          company={company}
          partnership={partnership ? { ...partnership, value } : null}
          isAdmin={me.role === "admin"}
        />
      </div>

      {(partnership?.notes || company.notes) && (
        <div className="mb-6 space-y-3 rounded-xl bg-muted/50 p-4 text-sm">
          {partnership?.notes && (
            <div>
              <h2 className="font-medium">Partnerstvo</h2>
              <p className="break-words whitespace-pre-wrap">
                {partnership.notes}
              </p>
            </div>
          )}
          {company.notes && (
            <div>
              <h2 className="font-medium">O firmi</h2>
              <p className="break-words whitespace-pre-wrap">{company.notes}</p>
            </div>
          )}
        </div>
      )}

      <h2 className="mb-3 font-medium">Kontakti ({contacts.length})</h2>
      {contacts.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          Firma nema nijedan kontakt.
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {contacts.map((contact) => {
            const phone = contact.mobile_phone || contact.phone;
            const href = phoneHref(phone);
            return (
              <li
                key={contact.id}
                className="min-w-0 space-y-2 rounded-xl border bg-card p-3 text-sm"
              >
                <div>
                  <ContactLink
                    contactId={contact.id}
                    className="font-medium break-words underline-offset-4 hover:underline"
                  >
                    {contact.name}
                  </ContactLink>
                  {(contact.job_title || contact.city) && (
                    <p className="break-words text-muted-foreground">
                      {[contact.job_title, contact.city]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <StatusBadge
                    status={contact.status}
                    pending={pendingEmail.has(contact.id)}
                  />
                  {contact.tag && <CategoryBadge category={contact.tag} />}
                  <BlockedBadge
                    reason={
                      blocked.get(contact.email?.trim().toLowerCase() ?? "")
                        ?.reason
                    }
                  />
                </div>
                {contact.email && (
                  <p className="flex items-center gap-1">
                    <span className="min-w-0 break-all">{contact.email}</span>
                    <CopyButton value={contact.email} label="Email" />
                  </p>
                )}
                {phone && (
                  <p className="flex items-center gap-1">
                    {href ? (
                      <a
                        href={href}
                        className="underline-offset-4 hover:underline"
                      >
                        {formatPhoneNumber(phone)}
                      </a>
                    ) : (
                      formatPhoneNumber(phone)
                    )}
                    <CopyButton value={phone} label="Telefon" />
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {contact.interactionCount > 0
                    ? `Kontaktiran ${contact.interactionCount} ${plural(contact.interactionCount, "put", "puta", "puta")}`
                    : "Nije kontaktiran"}
                  {contact.assignee && ` · Dodeljen: ${contact.assignee}`}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Istorija izmena</CardTitle>
        </CardHeader>
        <CardContent>
          <AuditList entries={audit ?? []} names={names} />
        </CardContent>
      </Card>
    </div>
  );
}
