import { ContactLink } from "@/components/contact-link";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { formatPhoneNumber, phoneHref } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MailIcon, NotebookPenIcon, PhoneIcon } from "lucide-react";
import Link from "next/link";

type CardContact = {
  id: number;
  company: string | null;
  job_title: string | null;
  email?: string | null;
  phone?: string | null;
  mobile_phone?: string | null;
  notes?: string | null;
};

// Kontakt na telefonu: ko je, u kom je statusu i tri radnje pod palcem. Ostalo
// (grad, datumi, ceo tekst beleške) je na stranici kontakta.
export function ContactCard({
  contact,
  name,
  selected,
  onSelect,
  badges,
  meta,
  menu,
  companyLink = false,
  rowProps,
  onCompose,
  onLog,
}: {
  contact: CardContact;
  name: string;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  // Status, kategorija, blokirana adresa…
  badges: React.ReactNode;
  meta?: string | null;
  menu?: React.ReactNode;
  companyLink?: boolean;
  // Izbor sa Cmd i Shift (lib/use-row-select.ts)
  rowProps?: React.ComponentProps<"article">;
  onCompose: () => void;
  onLog: () => void;
}) {
  // Mobilni prvo: sa telefona se najčešće zove mobilni
  const phone = contact.mobile_phone || contact.phone;
  const callHref = phoneHref(phone);

  return (
    <article
      {...rowProps}
      className={cn(
        "space-y-3 rounded-xl border bg-card p-3 text-sm",
        selected && "border-primary bg-primary/5",
      )}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          checked={selected}
          onCheckedChange={(value) => onSelect(value === true)}
          aria-label={`Izaberi kontakt ${name}`}
          className="mt-0.5"
        />
        <div className="min-w-0 flex-1">
          <ContactLink
            contactId={contact.id}
            className="block text-base leading-snug font-medium break-words underline-offset-4 hover:underline"
          >
            {name}
          </ContactLink>
          {(contact.job_title || contact.company) && (
            <p className="break-words text-muted-foreground">
              {contact.job_title}
              {contact.job_title && contact.company && " · "}
              {contact.company &&
                (companyLink ? (
                  <Link
                    href={`/firme/${encodeURIComponent(contact.company)}`}
                    className="text-foreground underline-offset-4 hover:underline"
                  >
                    {contact.company}
                  </Link>
                ) : (
                  <span className="text-foreground">{contact.company}</span>
                ))}
            </p>
          )}
        </div>
        {menu}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">{badges}</div>

      {(contact.email || phone) && (
        <p className="space-y-0.5 text-muted-foreground">
          {contact.email && (
            <span className="block truncate">{contact.email}</span>
          )}
          {phone && <span className="block">{formatPhoneNumber(phone)}</span>}
        </p>
      )}

      {contact.notes && (
        <p className="line-clamp-2 rounded-lg bg-muted/60 px-2.5 py-1.5 break-words">
          {contact.notes}
        </p>
      )}

      {meta && <p className="text-xs text-muted-foreground">{meta}</p>}

      <div className="grid grid-cols-3 gap-2">
        {callHref ? (
          <Button variant="outline" size="sm" asChild>
            <a href={callHref}>
              <PhoneIcon data-icon="inline-start" />
              Pozovi
            </a>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled title="Nema broja">
            <PhoneIcon data-icon="inline-start" />
            Pozovi
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={!contact.email}
          title={contact.email ? undefined : "Kontakt nema email adresu"}
          onClick={onCompose}
        >
          <MailIcon data-icon="inline-start" />
          Mejl
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onLog}
          aria-label="Evidentiraj kontaktiranje"
        >
          <NotebookPenIcon data-icon="inline-start" />
          Upiši
        </Button>
      </div>
    </article>
  );
}
