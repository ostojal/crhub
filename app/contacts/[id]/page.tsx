import { ContactAdminActions } from "@/components/contacts/contact-admin-actions";
import { getContactCategories } from "@/lib/categories";
import { CopyButton } from "@/components/copy-button";
import { ContactButtons } from "@/components/email/contact-buttons";
import {
  ContactEmailsList,
  type ContactEmailItem,
} from "@/components/email/contact-emails-list";
import { InteractionsList } from "@/components/interactions/interactions-list";
import { StatusPicker } from "@/components/contacts/status-picker";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { EmailStatus } from "@/lib/constants";
import { requireContactAccess } from "@/lib/dal";
import { PENDING_EMAIL_STATUSES } from "@/lib/email/status";
import { formatPhoneNumber } from "@/lib/format";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { format } from "date-fns";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function ContactDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  const contactId = Number(rawId);
  if (!Number.isInteger(contactId) || contactId <= 0) notFound();

  const supabase = createClient();

  // Kontakt je zajednički za sve projekte, ali dodela, status, istorija i
  // mejlovi se prikazuju samo za aktivan projekat
  const project = await requireActiveProject();

  // Provera pristupa i podaci idu istim kruženjem do baze — svi znaju
  // contactId. Kad pristupa nema, requireContactAccess preusmerava i render
  // nikad ne stigne do dohvaćenih redova.
  const [me, { data: contact }, { data: interactions }, { data: emails }] =
    await Promise.all([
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
          "id, user_id, subject, status, scheduled_at, sent_at, users(full_name, email)",
        )
        .eq("project_id", project.id)
        .eq("contact_id", contactId)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

  if (!contact) notFound();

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
    senderName: email.users?.full_name || email.users?.email || "—",
    // Isto pravilo koje primenjuje getEmailDetails — bez ovoga bi dugme
    // "Prikaži" stajalo i na tuđim mejlovima, samo da vrati grešku
    canOpen: me.role === "admin" || email.user_id === me.id,
  }));

  const backHref = me.role === "user" ? "/moji-kontakti" : "/contacts";
  const backLabel = me.role === "user" ? "Moji kontakti" : "Kontakti";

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
    {
      label: "Telefon",
      value: formatPhoneNumber(contact.phone),
      copy: contact.phone ?? undefined,
    },
    {
      label: "Mobilni",
      value: formatPhoneNumber(contact.mobile_phone),
      copy: contact.mobile_phone ?? undefined,
    },
    {
      label: "Dodat",
      value: format(contact.created_at, "dd.MM.yyyy."),
    },
    { label: "Dodeljeno", value: assigneeName },
  ];

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8">
      <Link
        href={backHref}
        className="mb-4 inline-flex items-center gap-1 text-sm text-foreground/60 hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        {backLabel}
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{name}</h1>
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
            {status?.interest_tag && (
              <Badge variant="outline">{status.interest_tag}</Badge>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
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
              categories={await getContactCategories()}
            />
          )}
          <ContactButtons
            contactId={contact.id}
            contactName={name}
            contactEmail={contact.email}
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
                  <dd className="flex items-center justify-end gap-1 text-right">
                    {field.value || (
                      <span className="text-muted-foreground">-</span>
                    )}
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
              <p className="text-sm whitespace-pre-wrap">{contact.notes}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {me.role === "admin"
                  ? "Nema beleške. Dodaje se kroz „Promeni info” ili iz menija reda u tabeli kontakata."
                  : "Nema beleške."}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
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
      </div>
    </div>
  );
}
