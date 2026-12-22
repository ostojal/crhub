import "server-only";

import { logAudit } from "@/lib/audit";
import type { Database } from "@/lib/database.types";
import { cancelScheduledEmails } from "@/lib/email/send";
import { chunks } from "@/lib/supabase/fetch-all";
import type { SupabaseClient } from "@supabase/supabase-js";

type Client = SupabaseClient<Database>;

export const IN_TRASH = "Kontakt je u korpi.";

export function contactLabel(contact: {
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  email: string | null;
}): string {
  const name = [contact.first_name, contact.last_name]
    .filter(Boolean)
    .join(" ");
  return (
    [name || contact.email, contact.company].filter(Boolean).join(", ") ||
    "Kontakt bez imena"
  );
}

// Kontakt ide u korpu: nestaje iz lista i pretrage, a istorija, dodele i
// statusi ostaju da bi vraćanje vratilo sve. Ništa mu se više ne šalje.
// Vraća broj kontakata koji su zaista prebačeni.
export async function trashContacts(
  supabase: Client,
  contactIds: number[],
  actor: string,
): Promise<number> {
  let count = 0;
  for (const part of chunks([...new Set(contactIds)])) {
    const { data, error } = await supabase
      .from("contacts")
      .update({ deleted_at: new Date().toISOString(), deleted_by: actor })
      .in("id", part)
      .is("deleted_at", null)
      .select("id, first_name, last_name, company, email");
    if (error) throw new Error(error.message);
    const moved = data ?? [];
    count += moved.length;
    if (moved.length === 0) continue;

    const ids = moved.map((contact) => contact.id);
    await cancelScheduledEmails(
      supabase,
      { contactIds: ids },
      "Kontakt je obrisan (u korpi).",
      actor,
    );
    await supabase
      .from("campaign_leads")
      .update({ status: "paused", last_error: IN_TRASH })
      .in("contact_id", ids)
      .eq("status", "active");
    await logAudit(
      supabase,
      moved.map((contact) => ({
        action: "contact.delete" as const,
        actor,
        contactId: contact.id,
        subject: contactLabel(contact),
      })),
    );
  }
  return count;
}

// Vraća kontakte iz korpe. Zakazani mejlovi i kampanje se namerno ne pokreću
// sami: od brisanja je moglo da prođe mnogo vremena.
export async function restoreContacts(
  supabase: Client,
  contactIds: number[],
  actor: string,
): Promise<number> {
  let count = 0;
  for (const part of chunks([...new Set(contactIds)])) {
    const { data, error } = await supabase
      .from("contacts")
      .update({ deleted_at: null, deleted_by: null })
      .in("id", part)
      .not("deleted_at", "is", null)
      .select("id, first_name, last_name, company, email");
    if (error) throw new Error(error.message);
    count += data?.length ?? 0;
    await logAudit(
      supabase,
      (data ?? []).map((contact) => ({
        action: "contact.restore" as const,
        actor,
        contactId: contact.id,
        subject: contactLabel(contact),
      })),
    );
  }
  return count;
}

// Trajno brisanje, moguće samo iz korpe. Prvo deca (u staroj šemi nema
// kaskadnog brisanja), pa sami kontakti.
export async function purgeContacts(
  supabase: Client,
  contactIds: number[],
  actor: string,
): Promise<number> {
  let count = 0;
  for (const part of chunks([...new Set(contactIds)])) {
    const { data: rows, error: readError } = await supabase
      .from("contacts")
      .select("id")
      .in("id", part)
      .not("deleted_at", "is", null);
    if (readError) throw new Error(readError.message);
    const ids = (rows ?? []).map((contact) => contact.id);
    if (ids.length === 0) continue;

    for (const table of [
      "interactions",
      "assignments",
      "contact_status",
    ] as const) {
      const { error } = await supabase
        .from(table)
        .delete()
        .in("contact_id", ids);
      if (error) throw new Error(error.message);
    }
    const { error } = await supabase.from("contacts").delete().in("id", ids);
    if (error) throw new Error(error.message);

    count += ids.length;
    // Trajno znači trajno: iz istorije izmena nestaju i njegovi podaci, a
    // ostaje samo da je neko obrisao kontakt pod tim brojem
    const { error: auditError } = await supabase
      .from("audit_log")
      .delete()
      .in("contact_id", ids);
    if (auditError) console.error(`[trash] ${auditError.message}`);
    await logAudit(
      supabase,
      ids.map((id) => ({
        action: "contact.purge" as const,
        actor,
        contactId: id,
        subject: `Kontakt #${id}`,
      })),
    );
  }
  return count;
}
