import { findCompany, loadCompany } from "@/lib/screens/company";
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
import { formatMoney, STAGE_LABELS } from "@/lib/companies/stages";
import { requireRole } from "@/lib/dal";
import { plural } from "@/lib/dates";
import { formatPhoneNumber, phoneHref } from "@/lib/format";
import { requireActiveProject } from "@/lib/projects";
import { ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

function companyName(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    // Ručno otkucan "%" u adresi
    return raw.trim();
  }
}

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
  void findCompany(companyName(rawName));
  const me = await requireRole("admin", "editor");
  const project = await requireActiveProject();
  const company = await findCompany(companyName(rawName));
  if (!company) notFound();

  const {
    partnership,
    contacts,
    pendingEmail,
    blocked,
    contacted,
    suggested,
    audit,
    names,
  } = await loadCompany(company, project);
  const value = partnership?.value ?? null;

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
          <AuditList entries={audit} names={names} />
        </CardContent>
      </Card>
    </div>
  );
}
