"use server";

import { getContactCategories } from "@/lib/categories";
import { COMMUNICATION_STATUSES, type ContactCategory } from "@/lib/constants";
import { logAudit } from "@/lib/audit";
import { setContactsStatus } from "@/lib/contact-status";
import { isInterestTag } from "@/lib/interest-tags";
import { MAX_BULK } from "@/lib/contacts/bulk";
import { contactChanges } from "@/lib/contacts/changes";
import {
  contactLabel,
  purgeContacts,
  restoreContacts,
  trashContacts,
} from "@/lib/contacts/trash";
import { plural } from "@/lib/dates";
import { checkProjectRole, checkRole } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import {
  CONTACT_IMPORT_CHUNK,
  type ContactImportRow,
} from "@/lib/contacts/import-fields";
import { DELETE_CHUNK } from "@/lib/contacts/email-tools";
import { parseGender } from "@/lib/email/salutation";
import { chunks, fetchAll } from "@/lib/supabase/fetch-all";
import { cleanText, isId, isOneOf, normalizeEmail } from "@/lib/validate";
import { revalidatePath } from "next/cache";

const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";

export type ContactInput = {
  first_name: string;
  last_name: string;
  company?: string;
  job_title?: string;
  email?: string;
  phone?: string;
  mobile_phone?: string;
  city?: string;
  category?: string;
  notes?: string;
  // "m" / "f" / "" (automatski po imenu)
  gender?: string;
  // Ime u vokativu za oslovljavanje; prazno = automatski
  vocative?: string;
};

type ContactRowInput = {
  first_name: string;
  last_name: string;
  company: string | null;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  mobile_phone: string | null;
  city: string | null;
  category: string | null;
  notes: string | null;
  gender?: "m" | "f" | null;
  vocative?: string | null;
};

type ParsedContact =
  { ok: true; row: ContactRowInput } | { ok: false; error: string };

function parseContactInput(
  input: ContactInput,
  categories: ContactCategory[],
): ParsedContact {
  const first_name = cleanText(input.first_name, 100);
  const last_name = cleanText(input.last_name, 100);
  if (!first_name || !last_name) {
    return { ok: false, error: "Ime i prezime su obavezni." };
  }

  const rawEmail = cleanText(input.email, 200);
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  if (rawEmail && !email) {
    return { ok: false, error: "Email adresa nije ispravna." };
  }

  // Prazno je dozvoljeno i znači "bez kategorije"
  const rawCategory = cleanText(input.category, 50);
  if (rawCategory && !categories.some((c) => c.value === rawCategory)) {
    return { ok: false, error: "Nepoznata kategorija." };
  }

  return {
    ok: true,
    row: {
      first_name,
      last_name,
      company: cleanText(input.company, 300),
      job_title: cleanText(input.job_title, 200),
      email,
      phone: cleanText(input.phone, 50),
      mobile_phone: cleanText(input.mobile_phone, 50),
      city: cleanText(input.city, 100),
      category: rawCategory,
      notes: cleanText(input.notes, 2000),
      // Polja oslovljavanja šalje samo forma koja ih prikazuje — bez njih
      // se postojeće vrednosti ne diraju
      ...(input.gender !== undefined
        ? { gender: parseGender(input.gender) }
        : {}),
      ...(input.vocative !== undefined
        ? { vocative: cleanText(input.vocative, 100) }
        : {}),
    },
  };
}

function revalidateContactPaths(contactId?: number) {
  revalidatePath("/contacts");
  if (contactId) revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/moji-kontakti");
  revalidatePath("/analitika");
  // Strana firme prikazuje iste kontakte; firma se pri izmeni može i
  // promeniti, pa se osvežavaju sve
  revalidatePath("/firme/[company]", "page");
  revalidatePath("/firme");
}

export async function createContact(
  input: ContactInput,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  const parsed = parseContactInput(input, await getContactCategories());
  if (!parsed.ok) return parsed;

  const supabase = createClient();
  const { data, error } = await supabase
    .from("contacts")
    .insert(parsed.row)
    .select("id")
    .single();

  if (error || !data) {
    return { ok: false, error: "Greška pri dodavanju kontakta." };
  }
  await logAudit(supabase, {
    action: "contact.create",
    actor: me.email,
    contactId: data.id,
    subject: contactLabel(parsed.row),
  });

  revalidateContactPaths();
  return { ok: true, message: "Kontakt je dodat." };
}

export type ImportContactsResult =
  | {
      ok: true;
      created: number;
      updated: number;
      skipped: number;
      invalid: number;
      unknownCategories: string[];
    }
  | { ok: false; error: string };

type ExistingContact = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  mobile_phone: string | null;
  city: string | null;
  category: string | null;
  notes: string | null;
  gender: string | null;
  vocative: string | null;
};

const IMPORT_TEXT_LIMITS = {
  first_name: 100,
  last_name: 100,
  company: 300,
  job_title: 200,
  phone: 50,
  mobile_phone: 50,
  city: 100,
  notes: 2000,
  vocative: 100,
} as const;

// Kontakt bez mejla se prepoznaje po imenu, prezimenu i firmi. Ime i prezime se
// porede spojeno: isto puno ime može da bude podeljeno na drugom mestu („Ana
// Marija” + „Petrović” ili „Ana” + „Marija Petrović”).
function nameKey(row: {
  first_name: string | null;
  last_name: string | null;
  company: string | null;
}): string | null {
  const name = nameWords(`${row.first_name ?? ""} ${row.last_name ?? ""}`);
  if (name.length === 0) return null;
  return `${name.join(" ")}|${(row.company ?? "").trim().toLowerCase()}`;
}

function nameWords(value: string): string[] {
  return value.toLowerCase().split(/\s+/).filter(Boolean);
}

// Puno ime upisano u jedno polje već sadrži i drugo: kontakt „Petar Petrović”
// bez prezimena ne sme dopunom da postane „Petar Petrović Petrović”
function alreadyInName(contact: ExistingContact, value: string): boolean {
  const present = nameWords(
    `${contact.first_name ?? ""} ${contact.last_name ?? ""}`,
  );
  return nameWords(value).every((word) => present.includes(word));
}

// Uvoz kontakata iz CSV-a. Postojeći kontakt (isti mejl, a bez mejla isto
// ime, prezime i firma) se ne duplira: preskače se, ili mu se — kad je
// `fillEmpty` uključen — popunjavaju samo polja koja su mu prazna.
export async function importContacts(
  rows: ContactImportRow[],
  options: { category: string | null; fillEmpty: boolean },
): Promise<ImportContactsResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (!Array.isArray(rows) || rows.length > CONTACT_IMPORT_CHUNK) {
    return { ok: false, error: "Neispravan deo fajla." };
  }

  const categories = await getContactCategories();
  const categoryByName = new Map<string, string>();
  for (const c of categories) {
    categoryByName.set(c.value.toLowerCase(), c.value);
    categoryByName.set(c.label.toLowerCase(), c.value);
  }
  const defaultCategory =
    options.category && categories.some((c) => c.value === options.category)
      ? options.category
      : null;

  const supabase = createClient();
  let existing: ExistingContact[];
  try {
    existing = await fetchAll<ExistingContact>((from, to) =>
      supabase
        .from("contacts")
        .select(
          "id, first_name, last_name, company, job_title, email, phone, mobile_phone, city, category, notes, gender, vocative",
        )
        .is("deleted_at", null)
        .order("id")
        .range(from, to),
    );
  } catch {
    return { ok: false, error: "Greška pri čitanju postojećih kontakata." };
  }

  const byEmail = new Map<string, ExistingContact>();
  const byName = new Map<string, ExistingContact>();
  for (const contact of existing) {
    const email = contact.email?.trim().toLowerCase();
    if (email && !byEmail.has(email)) byEmail.set(email, contact);
    const key = nameKey(contact);
    if (key && !byName.has(key)) byName.set(key, contact);
  }

  const unknownCategories = new Set<string>();
  const inserts: ContactRowInput[] = [];
  const updates: { id: number; patch: Partial<ContactRowInput> }[] = [];
  // Duplikati unutar istog fajla
  const seen = new Set<string>();
  let skipped = 0;
  let invalid = 0;

  for (const raw of rows) {
    if (!raw || typeof raw !== "object") {
      invalid += 1;
      continue;
    }
    const text = (key: keyof typeof IMPORT_TEXT_LIMITS) =>
      cleanText(
        typeof raw[key] === "string" ? raw[key] : "",
        IMPORT_TEXT_LIMITS[key],
      );

    const rawEmail = cleanText(
      typeof raw.email === "string" ? raw.email : "",
      200,
    );
    const email = rawEmail ? normalizeEmail(rawEmail) : null;

    let category = defaultCategory;
    const rawCategory = cleanText(
      typeof raw.category === "string" ? raw.category : "",
      100,
    );
    if (rawCategory) {
      const match = categoryByName.get(rawCategory.toLowerCase());
      if (match) category = match;
      else unknownCategories.add(rawCategory);
    }

    const row: ContactRowInput = {
      first_name: text("first_name") ?? "",
      last_name: text("last_name") ?? "",
      company: text("company"),
      job_title: text("job_title"),
      email,
      phone: text("phone"),
      mobile_phone: text("mobile_phone"),
      city: text("city"),
      category,
      notes: text("notes"),
      gender: parseGender(typeof raw.gender === "string" ? raw.gender : ""),
      vocative: text("vocative"),
    };

    // Neispravan mejl, ili red bez ičega po čemu bi se kontakt prepoznao
    if (
      (rawEmail && !email) ||
      (!email && !row.first_name && !row.last_name && !row.company)
    ) {
      invalid += 1;
      continue;
    }

    const key = email ? `e:${email}` : `n:${nameKey(row) ?? ""}`;
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);

    const match = email
      ? byEmail.get(email)
      : nameKey(row)
        ? byName.get(nameKey(row)!)
        : undefined;

    if (!match) {
      inserts.push(row);
      continue;
    }

    if (!options.fillEmpty) {
      skipped += 1;
      continue;
    }

    const patch: Partial<ContactRowInput> = {};
    for (const field of Object.keys(row) as (keyof ContactRowInput)[]) {
      const value = row[field];
      const current = match[field as keyof ExistingContact];
      if (
        (field === "first_name" || field === "last_name") &&
        alreadyInName(match, value ?? "")
      ) {
        continue;
      }
      if (value && (current === null || current === "")) {
        Object.assign(patch, { [field]: value });
      }
    }
    if (Object.keys(patch).length > 0) updates.push({ id: match.id, patch });
    else skipped += 1;
  }

  for (let i = 0; i < inserts.length; i += 100) {
    const { error } = await supabase
      .from("contacts")
      .insert(inserts.slice(i, i + 100));
    if (error) {
      return {
        ok: false,
        error: `Greška pri upisu kontakata (upisano ${i}).`,
      };
    }
  }

  for (const update of updates) {
    const { error } = await supabase
      .from("contacts")
      .update(update.patch)
      .eq("id", update.id);
    if (error) return { ok: false, error: "Greška pri dopuni kontakata." };
  }

  if (inserts.length + updates.length > 0) {
    await logAudit(supabase, {
      action: "contact.import",
      actor: me.email,
      details: { created: inserts.length, updated: updates.length },
    });
  }

  revalidateContactPaths();
  return {
    ok: true,
    created: inserts.length,
    updated: updates.length,
    skipped,
    invalid,
    unknownCategories: [...unknownCategories],
  };
}

// Samo oslovljavanje (pol i vokativ) — ispravka iz liste leadova kampanje.
// Sme i urednik, jer ne menja podatke kontakta, samo oblik obraćanja.
export async function setContactSalutation(
  contactId: number,
  input: { gender: string; vocative: string },
): Promise<ActionResult> {
  const me = await checkRole("admin", "editor");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (!isId(contactId)) return { ok: false, error: "Nepoznat kontakt." };

  const supabase = createClient();
  const { data: before } = await supabase
    .from("contacts")
    .select("*")
    .eq("id", contactId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!before) return { ok: false, error: "Kontakt više ne postoji." };

  const patch = {
    gender: parseGender(input.gender),
    vocative: cleanText(input.vocative, 100),
  };
  const { error } = await supabase
    .from("contacts")
    .update(patch)
    .eq("id", contactId);

  if (error) return { ok: false, error: "Greška pri čuvanju oslovljavanja." };

  const changes = contactChanges(before, patch);
  if (changes.length > 0) {
    await logAudit(supabase, {
      action: "contact.update",
      actor: me.email,
      contactId,
      subject: contactLabel(before),
      details: { changes },
    });
  }

  revalidateContactPaths(contactId);
  revalidatePath("/kampanje/[id]", "page");
  return { ok: true, message: "Oslovljavanje je sačuvano." };
}

export async function updateContact(
  contactId: number,
  input: ContactInput,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (!isId(contactId)) return { ok: false, error: "Nepoznat kontakt." };

  const parsed = parseContactInput(input, await getContactCategories());
  if (!parsed.ok) return parsed;

  const supabase = createClient();
  const { data: before } = await supabase
    .from("contacts")
    .select("*")
    .eq("id", contactId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!before) return { ok: false, error: "Kontakt više ne postoji." };

  const { error } = await supabase
    .from("contacts")
    .update(parsed.row)
    .eq("id", contactId);

  if (error) return { ok: false, error: "Greška pri izmeni kontakta." };

  const changes = contactChanges(before, parsed.row);
  if (changes.length > 0) {
    await logAudit(supabase, {
      action: "contact.update",
      actor: me.email,
      contactId,
      subject: contactLabel({ ...before, ...parsed.row }),
      details: { changes },
    });
  }

  revalidateContactPaths(contactId);
  return { ok: true, message: "Kontakt je izmenjen." };
}

export type ContactDeleteImpact =
  | { ok: true; interactions: number; assigned: boolean; scheduled: number }
  | { ok: false; error: string };

// Read helper za dijalog brisanja: šta kontakt nosi sa sobom u korpu.
// Kontakt je zajednički za sve projekte, pa se broji istorija sa svih.
export async function getContactDeleteImpact(
  contactId: number,
): Promise<ContactDeleteImpact> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (!isId(contactId)) return { ok: false, error: "Nepoznat kontakt." };

  const supabase = createClient();

  const [interactionsRes, assignmentsRes, scheduledRes] = await Promise.all([
    supabase
      .from("interactions")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", contactId),
    supabase
      .from("assignments")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", contactId),
    supabase
      .from("emails")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", contactId)
      .eq("status", "scheduled"),
  ]);

  return {
    ok: true,
    interactions: interactionsRes.count ?? 0,
    assigned: (assignmentsRes.count ?? 0) > 0,
    scheduled: scheduledRes.count ?? 0,
  };
}

function revalidateTrash() {
  revalidateContactPaths();
  revalidatePath("/contacts/[id]", "page");
  revalidatePath("/admin/korpa");
  revalidatePath("/mejlovi");
}

function validIds(contactIds: number[], max: number): boolean {
  return (
    Array.isArray(contactIds) &&
    contactIds.length > 0 &&
    contactIds.length <= max &&
    contactIds.every(isId)
  );
}

// Brisanje prebacuje kontakte u korpu. Kontakti su zajednički, pa nestaju sa
// svih projekata odjednom.
export async function deleteContacts(
  contactIds: number[],
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (!validIds(contactIds, MAX_BULK)) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }

  let count: number;
  try {
    count = await trashContacts(createClient(), contactIds, me.email);
  } catch {
    return { ok: false, error: "Greška pri brisanju kontakata." };
  }

  revalidateTrash();
  return {
    ok: true,
    message:
      contactIds.length === 1
        ? "Kontakt je prebačen u korpu."
        : `Prebačeno u korpu: ${count} ${plural(count, "kontakt", "kontakta", "kontakata")}.`,
  };
}

export async function deleteContact(contactId: number): Promise<ActionResult> {
  return deleteContacts([contactId]);
}

export async function restoreDeletedContacts(
  contactIds: number[],
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (!validIds(contactIds, MAX_BULK)) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }

  let count: number;
  try {
    count = await restoreContacts(createClient(), contactIds, me.email);
  } catch {
    return { ok: false, error: "Greška pri vraćanju kontakata." };
  }

  revalidateTrash();
  return {
    ok: true,
    message: `Vraćeno: ${count} ${plural(count, "kontakt", "kontakta", "kontakata")}. Otkazani mejlovi i kampanje ostaju zaustavljeni.`,
  };
}

export async function purgeDeletedContacts(
  contactIds: number[],
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (!validIds(contactIds, MAX_BULK)) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }

  let count: number;
  try {
    count = await purgeContacts(createClient(), contactIds, me.email);
  } catch {
    return { ok: false, error: "Greška pri trajnom brisanju." };
  }

  revalidateTrash();
  return {
    ok: true,
    message: `Trajno obrisano: ${count} ${plural(count, "kontakt", "kontakta", "kontakata")}.`,
  };
}

// Masovno brisanje iz alata (po mejl adresama, provera domena). Pretraživač
// šalje id-jeve u delovima od najviše DELETE_CHUNK.
export async function deleteContactsChunk(
  contactIds: number[],
): Promise<ActionResult> {
  if (Array.isArray(contactIds) && contactIds.length > DELETE_CHUNK) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }
  return deleteContacts(contactIds);
}

// Menja status jednog ili više kontakata. `interestTag === undefined` znači
// „ne diraj oznaku" — pri masovnoj izmeni kontakti imaju različite oznake, pa
// bi ih jedna vrednost sve pregazila.
export async function updateContactsStatus(
  contactIds: number[],
  status: string,
  interestTag: string | null | undefined,
): Promise<ActionResult> {
  // Status i oznaka interesa: urednik ih menja, ali sam kontakt ne dira
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;
  const { user: me, project } = ctx;

  if (!validIds(contactIds, MAX_BULK)) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }
  if (!isOneOf(status, COMMUNICATION_STATUSES)) {
    return { ok: false, error: "Nepoznat status." };
  }
  if (
    interestTag !== undefined &&
    interestTag !== null &&
    !(await isInterestTag(interestTag))
  ) {
    return { ok: false, error: "Nepoznata oznaka." };
  }

  const supabase = createClient();

  const statusOk = await setContactsStatus(
    supabase,
    project.id,
    contactIds,
    {
      communication_status: status,
      ...(interestTag !== undefined && { interest_tag: interestTag }),
    },
    me.email,
  );
  if (!statusOk) return { ok: false, error: "Greška pri izmeni statusa." };

  revalidateContactPaths();
  revalidatePath("/contacts/[id]", "page");

  return {
    ok: true,
    message:
      contactIds.length > 1
        ? `Status je izmenjen za ${contactIds.length} kontakata.`
        : "Status je izmenjen.",
  };
}

// Samo oznaka interesovanja (kolona u tabeli, strana kontakta, grupna izmena); null je skida.
// Status ostaje kakav jeste.
export async function setContactsInterestTag(
  contactIds: number[],
  tag: string | null,
): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;

  if (!validIds(contactIds, MAX_BULK)) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }
  if (tag !== null && !(await isInterestTag(tag))) {
    return { ok: false, error: "Nepoznata oznaka." };
  }

  const saved = await setContactsStatus(
    createClient(),
    ctx.project.id,
    contactIds,
    { interest_tag: tag },
    ctx.user.email,
  );
  if (!saved) return { ok: false, error: "Greška pri čuvanju oznake." };

  revalidateContactPaths();
  revalidatePath("/contacts/[id]", "page");
  return {
    ok: true,
    message:
      contactIds.length > 1
        ? `Oznaka je izmenjena za ${contactIds.length} kontakata.`
        : "Oznaka je sačuvana.",
  };
}

// Samo kategorija, za jedan ili više kontakata; null je skida. Kategorija je
// podatak o kontaktu i važi na svim projektima, pa je menja samo admin.
export async function setContactsCategory(
  contactIds: number[],
  category: string | null,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (!validIds(contactIds, MAX_BULK)) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }
  if (
    category !== null &&
    !(await getContactCategories()).some((c) => c.value === category)
  ) {
    return { ok: false, error: "Nepoznata kategorija." };
  }

  const supabase = createClient();
  const failed = { ok: false, error: "Greška pri izmeni kategorije." } as const;

  for (const part of chunks([...new Set(contactIds)])) {
    const { data: before, error: readError } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, company, email, category")
      .is("deleted_at", null)
      .in("id", part);
    if (readError) return failed;

    const changed = before.filter((c) => (c.category || null) !== category);
    if (changed.length === 0) continue;

    const { error } = await supabase
      .from("contacts")
      .update({ category })
      .in(
        "id",
        changed.map((c) => c.id),
      );
    if (error) return failed;

    await logAudit(
      supabase,
      changed.map((contact) => ({
        action: "contact.update" as const,
        actor: me.email,
        contactId: contact.id,
        subject: contactLabel(contact),
        details: { changes: contactChanges(contact, { category }) },
      })),
    );
  }

  revalidateContactPaths();
  revalidatePath("/contacts/[id]", "page");
  return {
    ok: true,
    message:
      contactIds.length > 1
        ? `Kategorija je izmenjena za ${contactIds.length} kontakata.`
        : "Kategorija je sačuvana.",
  };
}
