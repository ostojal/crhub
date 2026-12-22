"use server";

import { logAudit } from "@/lib/audit";
import { MAX_BULK } from "@/lib/contacts/bulk";
import { checkProjectRole, type CurrentUser } from "@/lib/dal";
import type { Database } from "@/lib/database.types";
import { cancelScheduledEmails } from "@/lib/email/send";
import { chunks, fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { cleanText, isId } from "@/lib/validate";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";

type Client = SupabaseClient<Database>;

const ACCESS_REMOVED = "Pošiljaocu je ukinut pristup ovom kontaktu.";

function revalidateAssignmentPaths() {
  revalidatePath("/contacts");
  revalidatePath("/contacts/[id]", "page");
  revalidatePath("/moji-kontakti");
  revalidatePath("/mejlovi");
  // Strana firme prikazuje kolonu „Dodeljen"
  revalidatePath("/firme/[company]", "page");
}

type Assignee = { id: number; name: string };

// Dodela sme da ide samo na naloge sa ulogom 'user'
async function getAssignee(
  supabase: Client,
  userId: number,
): Promise<Assignee | null> {
  const { data: user } = await supabase
    .from("users")
    .select("id, role, full_name, email")
    .eq("id", userId)
    .maybeSingle();

  if (user?.role !== "user") return null;
  return { id: user.id, name: user.full_name || user.email || `#${user.id}` };
}

function validIds(contactIds: number[]): boolean {
  return (
    Array.isArray(contactIds) &&
    contactIds.length > 0 &&
    contactIds.length <= MAX_BULK &&
    contactIds.every(isId)
  );
}

// Jedino mesto koje menja dodele: jedan izvršilac po kontaktu i projektu.
// `assignee` null = dodela se samo uklanja. Kome je pristup ukinut, tome se
// odmah otkazuju i zakazani mejlovi za te kontakte.
async function replaceAssignments(
  supabase: Client,
  me: CurrentUser,
  projectId: number,
  contactIds: number[],
  assignee: Assignee | null,
): Promise<boolean> {
  for (const part of chunks([...new Set(contactIds)])) {
    const { data: before, error: readError } = await supabase
      .from("assignments")
      .select("contact_id, user_id, users(full_name, email, role)")
      .eq("project_id", projectId)
      .in("contact_id", part);
    if (readError) return false;

    // Kontakt koji već radi ista osoba se ne dira
    const unchanged = new Set(
      assignee
        ? (before ?? [])
            .filter((row) => row.user_id === assignee.id)
            .map((row) => row.contact_id)
        : [],
    );
    const ids = part.filter((id) => !unchanged.has(id));
    if (ids.length === 0) continue;

    const { error: deleteError } = await supabase
      .from("assignments")
      .delete()
      .eq("project_id", projectId)
      .in("contact_id", ids);
    if (deleteError) return false;

    if (assignee) {
      const { error } = await supabase.from("assignments").insert(
        ids.map((contactId) => ({
          project_id: projectId,
          contact_id: contactId,
          user_id: assignee.id,
          assigned_by: me.email,
        })),
      );
      if (error) return false;
    }

    // Admin i urednik i bez dodele smeju da šalju, pa se njima ne otkazuje
    const lost = new Map<number, number[]>();
    for (const row of before ?? []) {
      if (!row.user_id || !row.contact_id) continue;
      if (unchanged.has(row.contact_id) || row.users?.role !== "user") continue;
      lost.set(row.user_id, [...(lost.get(row.user_id) ?? []), row.contact_id]);
    }
    for (const [userId, lostContacts] of lost) {
      await cancelScheduledEmails(
        supabase,
        { userId, projectId, contactIds: lostContacts },
        ACCESS_REMOVED,
        me.email,
      );
    }

    const names = new Map(
      (before ?? []).map((row) => [
        row.contact_id,
        row.users?.full_name || row.users?.email || null,
      ]),
    );
    await logAudit(
      supabase,
      ids
        .filter((id) => assignee || names.has(id))
        .map((contactId) => ({
          action: assignee
            ? ("assignment.add" as const)
            : ("assignment.remove" as const),
          actor: me.email,
          projectId,
          contactId,
          details: {
            from: names.get(contactId) ?? null,
            to: assignee?.name ?? null,
          },
        })),
    );
  }
  return true;
}

export async function assignContact(
  contactId: number,
  userId: number,
  overwrite: boolean,
): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;
  const { user: me, project } = ctx;

  if (!isId(contactId) || !isId(userId)) {
    return { ok: false, error: "Nepoznat kontakt ili korisnik." };
  }

  const supabase = createClient();
  const assignee = await getAssignee(supabase, userId);
  if (!assignee) {
    return { ok: false, error: "Izabrani nalog nema ulogu korisnika." };
  }

  const { data: existing } = await supabase
    .from("assignments")
    .select("id, user_id")
    .eq("project_id", project.id)
    .eq("contact_id", contactId)
    .limit(1)
    .maybeSingle();

  if (existing?.user_id === userId) {
    return { ok: false, error: "Kontakt je već dodeljen ovom korisniku." };
  }
  if (existing && !overwrite) {
    return { ok: false, error: "Kontakt je već dodeljen drugom korisniku." };
  }

  if (
    !(await replaceAssignments(supabase, me, project.id, [contactId], assignee))
  ) {
    return { ok: false, error: "Greška pri dodeli." };
  }

  revalidateAssignmentPaths();
  return { ok: true, message: "Kontakt je dodeljen." };
}

export async function assignContacts(
  contactIds: number[],
  userId: number,
): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;
  const { user: me, project } = ctx;

  if (!validIds(contactIds) || !isId(userId)) {
    return { ok: false, error: "Neispravan izbor kontakata ili korisnika." };
  }

  const supabase = createClient();
  const assignee = await getAssignee(supabase, userId);
  if (!assignee) {
    return { ok: false, error: "Izabrani nalog nema ulogu korisnika." };
  }

  if (
    !(await replaceAssignments(supabase, me, project.id, contactIds, assignee))
  ) {
    return { ok: false, error: "Greška pri dodeli." };
  }

  revalidateAssignmentPaths();
  return { ok: true, message: `Dodeljeno kontakata: ${contactIds.length}.` };
}

export async function assignCompany(
  rawCompany: string,
  userId: number,
): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;
  const { user: me, project } = ctx;

  const company = cleanText(rawCompany, 300);
  if (!company || !isId(userId)) {
    return { ok: false, error: "Neispravna kompanija ili korisnik." };
  }

  const supabase = createClient();
  const assignee = await getAssignee(supabase, userId);
  if (!assignee) {
    return { ok: false, error: "Izabrani nalog nema ulogu korisnika." };
  }

  // Poklapanje po tačnom nazivu firme, kako stoji u koloni company
  let contacts: { id: number }[];
  try {
    contacts = await fetchAll((from, to) =>
      supabase
        .from("contacts")
        .select("id")
        .eq("company", company)
        .is("deleted_at", null)
        .order("id")
        .range(from, to),
    );
  } catch {
    return { ok: false, error: "Greška pri dodeli." };
  }
  if (contacts.length === 0) {
    return { ok: false, error: "Kompanija nema nijedan kontakt." };
  }

  const ids = contacts.map((c) => c.id);
  if (!(await replaceAssignments(supabase, me, project.id, ids, assignee))) {
    return { ok: false, error: "Greška pri dodeli." };
  }

  revalidateAssignmentPaths();
  return {
    ok: true,
    message: `Dodeljeno kontakata firme ${company}: ${ids.length}.`,
  };
}

export async function unassignContacts(
  contactIds: number[],
): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;

  if (!validIds(contactIds)) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }

  const done = await replaceAssignments(
    createClient(),
    ctx.user,
    ctx.project.id,
    contactIds,
    null,
  );
  if (!done) return { ok: false, error: "Greška pri uklanjanju dodela." };

  revalidateAssignmentPaths();
  return {
    ok: true,
    message:
      contactIds.length === 1 ? "Dodela je uklonjena." : "Dodele su uklonjene.",
  };
}

export async function unassignContact(
  contactId: number,
): Promise<ActionResult> {
  return unassignContacts([contactId]);
}

export type CompanyAssignmentInfo =
  { ok: true; total: number; assigned: number } | { ok: false; error: string };

// Read helper za dijalog dodele: koliko kontakata firma ima i koliko ih je
// već dodeljeno nekom korisniku
export async function getCompanyAssignmentInfo(
  rawCompany: string,
): Promise<CompanyAssignmentInfo> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;
  const { project } = ctx;

  const company = cleanText(rawCompany, 300);
  if (!company) return { ok: false, error: "Neispravna kompanija." };

  const supabase = createClient();

  const { data: contacts, error } = await supabase
    .from("contacts")
    .select("id, assignments(id)")
    .eq("company", company)
    .is("deleted_at", null)
    .eq("assignments.project_id", project.id);

  if (error) return { ok: false, error: "Greška pri čitanju firme." };

  const total = contacts?.length ?? 0;
  const assigned =
    contacts?.filter((c) => (c.assignments?.length ?? 0) > 0).length ?? 0;

  return { ok: true, total, assigned };
}
