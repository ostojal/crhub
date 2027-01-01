import { ContactLink } from "@/components/contact-link";
import { describeAudit } from "@/lib/audit-view";
import type { AuditLogRow } from "@/lib/database.types";
import { formatDateTime } from "@/lib/dates";

type Entry = Pick<
  AuditLogRow,
  | "id"
  | "action"
  | "actor"
  | "subject"
  | "details"
  | "created_at"
  | "contact_id"
>;

// Istorija izmena: ko je, kada i šta promenio. `showSubject` = na strani koja
// nije o jednom kontaktu treba reći i na koga se izmena odnosi.
export function AuditList({
  entries,
  showSubject = false,
  names = {},
}: {
  entries: Entry[];
  showSubject?: boolean;
  // Mejl → ime člana tima
  names?: Record<string, string>;
}) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">Nema izmena.</p>;
  }

  return (
    <ul className="divide-y">
      {entries.map((entry) => {
        const { title, lines, changes } = describeAudit(entry);
        return (
          <li key={entry.id} className="py-3 text-sm first:pt-0 last:pb-0">
            <p className="font-medium break-words">{title}</p>
            {showSubject && entry.subject && (
              <p className="break-words">
                {entry.contact_id && entry.action !== "contact.purge" ? (
                  <ContactLink
                    contactId={entry.contact_id}
                    className="underline-offset-4 hover:underline"
                  >
                    {entry.subject}
                  </ContactLink>
                ) : (
                  entry.subject
                )}
              </p>
            )}
            {lines.filter(Boolean).map((line) => (
              <p key={line} className="break-words text-muted-foreground">
                {line}
              </p>
            ))}
            {changes.map((change) => (
              <p
                key={change.label}
                className="break-words text-muted-foreground"
              >
                {change.label}: {change.from ?? "prazno"} →{" "}
                <span className="text-foreground">{change.to ?? "prazno"}</span>
              </p>
            ))}
            <p className="mt-0.5 text-xs text-muted-foreground">
              {formatDateTime(entry.created_at)} ·{" "}
              {names[entry.actor.toLowerCase()] ?? entry.actor}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
