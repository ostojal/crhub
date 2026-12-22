import "server-only";

import { logAudit } from "@/lib/audit";
import { chunks } from "@/lib/supabase/fetch-all";
import type {
  CommunicationStatus,
  Database,
  InterestTag,
} from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";

export type StatusPatch = {
  communication_status?: CommunicationStatus;
  interest_tag?: InterestTag | null;
};

// Logički jedan red statusa po kontaktu i projektu: ako red postoji, menja se
// najnoviji; inače se ubacuje novi. Sva čitanja tretiraju najnoviji red kao
// aktuelan. Isti kontakt ima odvojen status na svakom projektu — na DigiHack-u
// može biti "Prihvaćeno", a na GreenTour-u "Nije kontaktiran".
//
// Jedino mesto u aplikaciji koje menja status, pa se ovde beleži i istorija
// izmena (ko, sa čega, na šta).
export async function setContactsStatus(
  supabase: SupabaseClient<Database>,
  projectId: number,
  contactIds: number[],
  patch: StatusPatch,
  updatedBy: string,
): Promise<boolean> {
  if (
    patch.communication_status === undefined &&
    patch.interest_tag === undefined
  ) {
    return true;
  }

  for (const part of chunks([...new Set(contactIds)])) {
    const { data: rows, error: readError } = await supabase
      .from("contact_status")
      .select("id, contact_id, communication_status, interest_tag")
      .eq("project_id", projectId)
      .in("contact_id", part)
      .order("updated_at", { ascending: false });
    if (readError) return false;

    const current = new Map<number, NonNullable<typeof rows>[number]>();
    for (const row of rows ?? []) {
      if (row.contact_id !== null && !current.has(row.contact_id)) {
        current.set(row.contact_id, row);
      }
    }

    const existing = [...current.values()].map((row) => row.id);
    if (existing.length > 0) {
      const { error } = await supabase
        .from("contact_status")
        .update({
          ...patch,
          updated_at: new Date().toISOString(),
          updated_by: updatedBy,
        })
        .in("id", existing);
      if (error) return false;
    }

    const missing = part.filter((id) => !current.has(id));
    if (missing.length > 0) {
      const { error } = await supabase.from("contact_status").insert(
        missing.map((contactId) => ({
          project_id: projectId,
          contact_id: contactId,
          communication_status: patch.communication_status ?? null,
          interest_tag: patch.interest_tag ?? null,
          updated_by: updatedBy,
        })),
      );
      if (error) return false;
    }

    // Istek roka za follow up nije ničija izmena, a jednim prolazom pogodi i
    // hiljade kontakata — zatrpao bi istoriju
    if (
      updatedBy === "sistem" &&
      patch.communication_status === "Poslati follow up"
    ) {
      continue;
    }

    await logAudit(
      supabase,
      part.flatMap((contactId) => {
        const before = current.get(contactId);
        const details: Record<string, string | null> = {};
        const from = before?.communication_status ?? "Nije kontaktiran";
        if (
          patch.communication_status !== undefined &&
          patch.communication_status !== from
        ) {
          details.from = from;
          details.to = patch.communication_status;
        }
        const tag = before?.interest_tag ?? null;
        if (patch.interest_tag !== undefined && patch.interest_tag !== tag) {
          details.tagFrom = tag;
          details.tagTo = patch.interest_tag;
        }
        if (Object.keys(details).length === 0) return [];
        return [
          {
            action: "status.change" as const,
            actor: updatedBy,
            projectId,
            contactId,
            details,
          },
        ];
      }),
    );
  }

  return true;
}

export async function setContactStatus(
  supabase: SupabaseClient<Database>,
  projectId: number,
  contactId: number,
  patch: StatusPatch,
  updatedBy: string,
): Promise<boolean> {
  return setContactsStatus(supabase, projectId, [contactId], patch, updatedBy);
}

export type ContactStatusRow = {
  communication_status: CommunicationStatus | null;
  interest_tag: InterestTag | null;
  updated_at: string;
};

// Aktuelan status za spisak kontakata. Koriste ga mesta gde
// bi status inače stigao kroz dvostruko ugnežđen select (kontakt unutar
// dodele ili unutar mejla) — PostgREST tamo traži filter po punoj putanji,
// pa je odvojen upit i jasniji i sigurniji.
export async function getContactStatuses(
  supabase: SupabaseClient<Database>,
  projectId: number,
  contactIds: number[],
): Promise<Map<number, ContactStatusRow>> {
  const byContact = new Map<number, ContactStatusRow>();
  if (contactIds.length === 0) return byContact;

  const parts = await Promise.all(
    chunks([...new Set(contactIds)]).map((part) =>
      supabase
        .from("contact_status")
        .select("contact_id, communication_status, interest_tag, updated_at")
        .eq("project_id", projectId)
        .in("contact_id", part)
        .order("updated_at", { ascending: false }),
    ),
  );

  for (const { data } of parts) {
    // Redovi stižu opadajuće po updated_at, pa je prvi viđeni za kontakt
    // ujedno i aktuelan
    for (const row of data ?? []) {
      if (row.contact_id === null || byContact.has(row.contact_id)) continue;
      byContact.set(row.contact_id, {
        communication_status: row.communication_status,
        interest_tag: row.interest_tag,
        updated_at: row.updated_at,
      });
    }
  }

  return byContact;
}
