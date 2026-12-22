"use server";

import { logAudit } from "@/lib/audit";
import { loadCompanies, stageFromStatuses } from "@/lib/companies/load";
import { CURRENCIES, STAGE_LABELS, STAGES } from "@/lib/companies/stages";
import type { ContactChange } from "@/lib/contacts/changes";
import { contactLabel } from "@/lib/contacts/trash";
import { checkProjectRole, checkRole } from "@/lib/dal";
import type {
  CommunicationStatus,
  Currency,
  Json,
  PartnershipStage,
} from "@/lib/database.types";
import { chunks, fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { cleanText, isId, isOneOf } from "@/lib/validate";
import { revalidatePath } from "next/cache";

const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";
const NOT_FOUND = "Firma ne postoji.";
const MAX_VALUE = 999_999_999_999;
const MAX_MERGE = 50;

function revalidateCompanies() {
  revalidatePath("/firme", "layout");
  revalidatePath("/contacts", "layout");
}

export type PartnershipInput = {
  stage?: PartnershipStage;
  // null = vrednost nije poznata
  value?: number | null;
  currency?: Currency;
  notes?: string;
};

// Upisuje fazu, vrednost i belešku firme na aktivnom projektu. Firma koje nema
// na tabli se ovim dodaje. `projectId` je projekat sa kog je strana otvorena:
// ako je u međuvremenu (drugi tab) aktivan neki drugi, izmena se odbija.
export async function savePartnership(
  projectId: number,
  companyId: number,
  input: PartnershipInput,
): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;
  if (projectId !== ctx.project.id) {
    return {
      ok: false,
      error: "Aktivan je drugi projekat. Osveži stranu pa ponovi.",
    };
  }
  if (!isId(companyId)) return { ok: false, error: NOT_FOUND };

  const patch: PartnershipInput = {};
  if (input.stage !== undefined) {
    if (!isOneOf(input.stage, STAGES)) {
      return { ok: false, error: "Nepoznata faza." };
    }
    patch.stage = input.stage;
  }
  if (input.value !== undefined) {
    if (
      input.value !== null &&
      !(
        typeof input.value === "number" &&
        input.value >= 0 &&
        input.value <= MAX_VALUE
      )
    ) {
      return { ok: false, error: "Vrednost mora biti pozitivan broj." };
    }
    patch.value =
      input.value === null ? null : Math.round(input.value * 100) / 100;
  }
  if (input.currency !== undefined) {
    if (!isOneOf(input.currency, CURRENCIES)) {
      return { ok: false, error: "Nepoznata valuta." };
    }
    patch.currency = input.currency;
  }

  const supabase = createClient();
  const [{ data: company }, { data: before }] = await Promise.all([
    supabase.from("companies").select("name").eq("id", companyId).maybeSingle(),
    supabase
      .from("partnerships")
      .select("stage, value, currency")
      .eq("project_id", projectId)
      .eq("company_id", companyId)
      .maybeSingle(),
  ]);
  if (!company) return { ok: false, error: NOT_FOUND };

  const { data: after, error } = await supabase
    .from("partnerships")
    .upsert(
      {
        project_id: projectId,
        company_id: companyId,
        ...patch,
        ...(input.notes !== undefined && {
          notes: cleanText(input.notes, 2000),
        }),
        updated_by: ctx.user.email,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "project_id,company_id" },
    )
    .select("stage, value, currency")
    .single();
  if (error) return { ok: false, error: "Partnerstvo nije sačuvano." };

  const details: Record<string, Json> = {};
  if (before?.stage !== after.stage) {
    details.stageFrom = before?.stage ?? null;
    details.stageTo = after.stage;
  }
  const number = (value: number | null | undefined) =>
    value === null || value === undefined ? null : Number(value);
  const [from, to] = [number(before?.value), number(after.value)];
  if (from !== to || (to !== null && before?.currency !== after.currency)) {
    details.valueFrom = from;
    details.currencyFrom = before?.currency ?? null;
    details.valueTo = to;
    details.currencyTo = after.currency;
  }
  if (Object.keys(details).length > 0) {
    await logAudit(supabase, {
      action: "partnership.change",
      actor: ctx.user.email,
      projectId,
      companyId,
      subject: company.name,
      details,
    });
  }

  revalidatePath("/firme", "layout");
  return {
    ok: true,
    message:
      before?.stage === after.stage
        ? "Partnerstvo je sačuvano."
        : `${company.name}: ${STAGE_LABELS[after.stage]}.`,
  };
}

export async function removePartnership(
  projectId: number,
  companyId: number,
): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;
  if (projectId !== ctx.project.id || !isId(companyId)) {
    return { ok: false, error: "Osveži stranu pa ponovi." };
  }

  const supabase = createClient();
  const { data, error } = await supabase
    .from("partnerships")
    .delete()
    .eq("project_id", projectId)
    .eq("company_id", companyId)
    .select("stage, value, currency, notes, companies(name)")
    .maybeSingle();
  if (error) return { ok: false, error: "Firma nije skinuta sa table." };
  if (data) {
    await logAudit(supabase, {
      action: "partnership.change",
      actor: ctx.user.email,
      projectId,
      companyId,
      subject: data.companies?.name,
      // Vrednost i beleška se brišu sa redom, pa ostaju zapisane ovde
      details: {
        removed: true,
        stageFrom: data.stage,
        valueFrom: data.value === null ? null : Number(data.value),
        currencyFrom: data.currency,
        notes: data.notes,
      },
    });
  }

  revalidatePath("/firme", "layout");
  return { ok: true, message: "Firma je skinuta sa table." };
}

// Dodaje na tablu firme čiji su kontakti već kontaktirani, u fazu koja
// odgovara njihovom statusu. Firme koje su već na tabli ne dira.
export async function fillBoardFromStatuses(): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;
  const supabase = createClient();
  const projectId = ctx.project.id;

  const [contacts, statuses, existing] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from("contacts")
        .select("id, company_id")
        .is("deleted_at", null)
        .not("company_id", "is", null)
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("contact_status")
        .select("contact_id, communication_status")
        .eq("project_id", projectId)
        .order("updated_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("partnerships")
        .select("company_id")
        .eq("project_id", projectId)
        .order("id")
        .range(from, to),
    ),
  ]);

  // Najnoviji red je prvi; stariji redovi istog kontakta se preskaču
  const current = new Map<number, CommunicationStatus | null>();
  for (const row of statuses) {
    if (row.contact_id !== null && !current.has(row.contact_id)) {
      current.set(row.contact_id, row.communication_status);
    }
  }
  const onBoard = new Set(existing.map((row) => row.company_id));
  const byCompany = new Map<number, (CommunicationStatus | null)[]>();
  for (const { id, company_id: companyId } of contacts) {
    if (companyId === null || onBoard.has(companyId)) continue;
    const list = byCompany.get(companyId) ?? [];
    list.push(current.get(id) ?? null);
    byCompany.set(companyId, list);
  }

  const rows = [...byCompany].flatMap(([companyId, list]) => {
    const stage = stageFromStatuses(list);
    return stage
      ? [
          {
            project_id: projectId,
            company_id: companyId,
            stage,
            updated_by: ctx.user.email,
          },
        ]
      : [];
  });
  if (rows.length === 0) {
    return { ok: true, message: "Nema novih firmi za tablu." };
  }

  for (const part of chunks(rows, 500)) {
    const { error } = await supabase.from("partnerships").upsert(part, {
      onConflict: "project_id,company_id",
      ignoreDuplicates: true,
    });
    if (error) return { ok: false, error: "Tabla nije popunjena do kraja." };
  }
  await logAudit(supabase, {
    action: "partnership.change",
    actor: ctx.user.email,
    projectId,
    subject: `Tabla firmi, ${ctx.project.name}`,
    details: { filled: rows.length },
  });

  revalidatePath("/firme", "layout");
  return { ok: true, message: `Dodato firmi na tablu: ${rows.length}.` };
}

export async function updateCompany(
  companyId: number,
  input: { name: string; website: string; city: string; notes: string },
): Promise<ActionResult & { name?: string }> {
  const me = await checkRole("admin", "editor");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (!isId(companyId)) return { ok: false, error: NOT_FOUND };

  const name = cleanText(input.name, 200);
  if (!name) return { ok: false, error: "Upiši naziv firme." };
  let website = cleanText(input.website, 300);
  if (website) {
    if (!/^https?:\/\//i.test(website)) website = `https://${website}`;
    const url = URL.canParse(website) ? new URL(website) : null;
    if (!url || !url.hostname.includes(".")) {
      return { ok: false, error: "Adresa sajta nije ispravna." };
    }
    website = url.href;
  }
  const next = {
    website,
    city: cleanText(input.city, 100),
    notes: cleanText(input.notes, 5000),
  };

  const supabase = createClient();
  const { data: before } = await supabase
    .from("companies")
    .select("name, website, city, notes")
    .eq("id", companyId)
    .maybeSingle();
  if (!before) return { ok: false, error: NOT_FOUND };

  // Naziv se menja i na svim kontaktima firme, a podatke kontakta menja samo
  // admin
  const renamed = name !== before.name;
  if (renamed) {
    if (me.role !== "admin") {
      return { ok: false, error: "Naziv firme menja samo administrator." };
    }
    const { error } = await supabase.rpc("rename_company", {
      p_id: companyId,
      p_name: name,
    });
    if (error?.code === "23505") {
      return {
        ok: false,
        error: `Firma „${name}” već postoji. Spoji ih umesto preimenovanja.`,
      };
    }
    if (error) return { ok: false, error: "Naziv nije promenjen." };
  }

  const { error } = await supabase
    .from("companies")
    .update({ ...next, updated_at: new Date().toISOString() })
    .eq("id", companyId);
  if (error) return { ok: false, error: "Podaci firme nisu sačuvani." };

  const changes: ContactChange[] = [
    { label: "Naziv", from: before.name, to: name },
    { label: "Sajt", from: before.website, to: next.website },
    { label: "Grad", from: before.city, to: next.city },
    { label: "Beleška", from: before.notes, to: next.notes },
  ].filter((change) => change.from !== change.to);
  if (changes.length > 0) {
    await logAudit(supabase, {
      action: "company.update",
      actor: me.email,
      companyId,
      subject: name,
      details: { changes },
    });
  }

  revalidateCompanies();
  return { ok: true, message: "Firma je sačuvana.", name };
}

// Izbor firme uz kucanje (spajanje firmi, dodavanje na tablu)
export async function searchCompanies(
  query: string,
): Promise<{ id: number; name: string; detail: string; onBoard: boolean }[]> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return [];
  const term = typeof query === "string" ? query.trim().slice(0, 100) : "";
  if (term.length < 2) return [];
  const companies = await loadCompanies(createClient(), ctx.project.id, term);
  return companies.slice(0, 10).map((company) => ({
    id: company.id,
    name: company.name,
    onBoard: company.stage !== null,
    detail: [
      `kontakata: ${company.contacts}`,
      company.stage && STAGE_LABELS[company.stage],
    ]
      .filter(Boolean)
      .join(" · "),
  }));
}

function mergeIds(keepId: number, removeIds: number[]): number[] | null {
  if (!isId(keepId) || !Array.isArray(removeIds)) return null;
  const ids = [...new Set(removeIds)].filter((id) => id !== keepId);
  return ids.length > 0 && ids.length <= MAX_MERGE && ids.every(isId)
    ? ids
    : null;
}

export async function mergeCompanies(
  keepId: number,
  removeIds: number[],
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };
  const ids = mergeIds(keepId, removeIds);
  if (!ids) return { ok: false, error: "Izaberi bar dve firme." };

  const supabase = createClient();
  const { data } = await supabase
    .from("companies")
    .select("id, name")
    .in("id", [keepId, ...ids]);
  const keep = data?.find((company) => company.id === keepId);
  const removed = (data ?? []).filter((company) => company.id !== keepId);
  if (!keep || removed.length !== ids.length) {
    return {
      ok: false,
      error: "Neka od firmi više ne postoji. Osveži stranu.",
    };
  }

  const { error } = await supabase.rpc("merge_companies", {
    p_keep: keepId,
    p_remove: ids,
  });
  if (error) {
    console.error(`[firme] Spajanje nije uspelo: ${error.message}`);
    return { ok: false, error: "Firme nisu spojene. Ništa nije promenjeno." };
  }

  await logAudit(supabase, {
    action: "company.merge",
    actor: me.email,
    companyId: keepId,
    subject: keep.name,
    details: { merged: removed.map((company) => company.name).join(", ") },
  });
  revalidateCompanies();
  return { ok: true, message: `Firme su spojene u „${keep.name}”.` };
}

export async function mergeContacts(
  keepId: number,
  removeIds: number[],
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };
  const ids = mergeIds(keepId, removeIds);
  if (!ids) return { ok: false, error: "Izaberi bar dva kontakta." };

  const supabase = createClient();
  const { data } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, company, email")
    .in("id", [keepId, ...ids])
    .is("deleted_at", null);
  const keep = data?.find((contact) => contact.id === keepId);
  const removed = (data ?? []).filter((contact) => contact.id !== keepId);
  if (!keep || removed.length !== ids.length) {
    return {
      ok: false,
      error: "Neki od kontakata više ne postoji. Osveži stranu.",
    };
  }

  const { error } = await supabase.rpc("merge_contacts", {
    p_keep: keepId,
    p_remove: ids,
    p_actor: me.email,
  });
  if (error) {
    console.error(`[kontakti] Spajanje nije uspelo: ${error.message}`);
    return {
      ok: false,
      error: "Kontakti nisu spojeni. Ništa nije promenjeno.",
    };
  }

  await logAudit(supabase, {
    action: "contact.merge",
    actor: me.email,
    contactId: keepId,
    subject: contactLabel(keep),
    details: { merged: removed.map(contactLabel).join("; ") },
  });
  revalidateCompanies();
  revalidatePath("/admin/korpa");
  revalidatePath("/moji-kontakti");
  return {
    ok: true,
    message: `Kontakti su spojeni u „${contactLabel(keep)}”. Duplikati su u korpi.`,
  };
}
