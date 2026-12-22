import "server-only";

import type { AuditLogRow, Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";

type Client = SupabaseClient<Database>;

export type AuditAction =
  | "contact.create"
  | "contact.update"
  | "contact.delete"
  | "contact.restore"
  | "contact.purge"
  | "contact.merge"
  | "contact.import"
  | "status.change"
  | "assignment.add"
  | "assignment.remove"
  | "email.cancelled"
  | "company.update"
  | "company.merge"
  | "partnership.change"
  | "user.role"
  | "user.delete"
  | "campaign.status";

export type AuditEntry = {
  action: AuditAction;
  // Mejl korisnika, adresa naloga kampanje ili "sistem"
  actor: string;
  projectId?: number | null;
  contactId?: number | null;
  companyId?: number | null;
  subject?: string | null;
  details?: AuditLogRow["details"];
};

const CHUNK = 500;

// Trag izmene. Nikad ne obara samu izmenu: ona je u tom trenutku već upisana.
export async function logAudit(
  supabase: Client,
  entries: AuditEntry | AuditEntry[],
): Promise<void> {
  const rows = (Array.isArray(entries) ? entries : [entries]).map((entry) => ({
    action: entry.action,
    actor: entry.actor,
    project_id: entry.projectId ?? null,
    contact_id: entry.contactId ?? null,
    company_id: entry.companyId ?? null,
    subject: entry.subject?.slice(0, 300) ?? null,
    details: entry.details ?? {},
  }));

  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await supabase
      .from("audit_log")
      .insert(rows.slice(i, i + CHUNK));
    if (error) console.error(`[audit] Upis nije uspeo: ${error.message}`);
  }
}
