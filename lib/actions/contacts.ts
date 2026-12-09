"use server";

import { getContactCategories } from "@/lib/categories";
import {
  COMMUNICATION_STATUSES,
  INTEREST_TAGS,
  type ContactCategory,
} from "@/lib/constants";
import { setContactStatus } from "@/lib/contact-status";
import { checkProjectRole, checkRole } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import {
  CONTACT_IMPORT_CHUNK,
  type ContactImportRow,
} from "@/lib/contacts/import-fields";
import { DELETE_CHUNK } from "@/lib/contacts/email-tools";
import { parseGender } from "@/lib/email/salutation";
import { fetchAll } from "@/lib/supabase/fetch-all";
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
}

export async function createContact(
  input: ContactInput,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  const parsed = parseContactInput(input, await getContactCategories());
  if (!parsed.ok) return parsed;

  const supabase = createClient();
  const { error } = await supabase.from("contacts").insert(parsed.row);

  if (error) return { ok: false, error: "Greška pri dodavanju kontakta." };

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

// Kontakt bez mejla se prepoznaje po imenu, prezimenu i firmi
function nameKey(row: {
  first_name: string | null;
  last_name: string | null;
  company: string | null;
}): string | null {
  const parts = [row.first_name, row.last_name, row.company].map((v) =>
    (v ?? "").trim().toLowerCase(),
  );
  if (!parts[0] && !parts[1]) return null;
  return parts.join("|");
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
  const { error } = await supabase
    .from("contacts")
    .update({
      gender: parseGender(input.gender),
      vocative: cleanText(input.vocative, 100),
    })
    .eq("id", contactId);

  if (error) return { ok: false, error: "Greška pri čuvanju oslovljavanja." };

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
  const { error } = await supabase
    .from("contacts")
    .update(parsed.row)
    .eq("id", contactId);

  if (error) return { ok: false, error: "Greška pri izmeni kontakta." };

  revalidateContactPaths(contactId);
  return { ok: true, message: "Kontakt je izmenjen." };
}

export type ContactDeleteImpact =
  | { ok: true; interactions: number; assigned: boolean }
  | { ok: false; error: string };

// Read helper za dijalog brisanja: šta se sve briše zajedno sa kontaktom.
// Kontakt je zajednički za sve projekte, pa se broji istorija sa svih.
export async function getContactDeleteImpact(
  contactId: number,
): Promise<ContactDeleteImpact> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (!isId(contactId)) return { ok: false, error: "Nepoznat kontakt." };

  const supabase = createClient();

  const [interactionsRes, assignmentsRes] = await Promise.all([
    supabase
      .from("interactions")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", contactId),
    supabase
      .from("assignments")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", contactId),
  ]);

  return {
    ok: true,
    interactions: interactionsRes.count ?? 0,
    assigned: (assignmentsRes.count ?? 0) > 0,
  };
}

export async function deleteContact(contactId: number): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (!isId(contactId)) return { ok: false, error: "Nepoznat kontakt." };

  const supabase = createClient();

  // Prvo deca (nema kaskadnog brisanja u šemi), pa sam kontakt. Kontakt je
  // zajednički, pa nestaje sa svih projekata odjednom.
  for (const table of [
    "interactions",
    "assignments",
    "contact_status",
  ] as const) {
    const { error } = await supabase
      .from(table)
      .delete()
      .eq("contact_id", contactId);

    if (error) return { ok: false, error: "Greška pri brisanju kontakta." };
  }

  const { error } = await supabase
    .from("contacts")
    .delete()
    .eq("id", contactId);

  if (error) return { ok: false, error: "Greška pri brisanju kontakta." };

  revalidateContactPaths(contactId);
  return { ok: true, message: "Kontakt je obrisan." };
}

const MAX_BULK = 25;

// Prvo deca (nema kaskadnog brisanja u šemi), pa sami kontakti. Kontakti su
// zajednički, pa nestaju sa svih projekata odjednom.
async function removeContacts(contactIds: number[]): Promise<boolean> {
  const supabase = createClient();

  for (const table of [
    "interactions",
    "assignments",
    "contact_status",
  ] as const) {
    const { error } = await supabase
      .from(table)
      .delete()
      .in("contact_id", contactIds);

    if (error) return false;
  }

  const { error } = await supabase
    .from("contacts")
    .delete()
    .in("id", contactIds);

  return !error;
}

export async function deleteContacts(
  contactIds: number[],
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (
    !Array.isArray(contactIds) ||
    contactIds.length === 0 ||
    contactIds.length > MAX_BULK ||
    !contactIds.every(isId)
  ) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }

  if (!(await removeContacts(contactIds))) {
    return { ok: false, error: "Greška pri brisanju kontakata." };
  }

  revalidateContactPaths();
  return { ok: true, message: `Obrisano kontakata: ${contactIds.length}.` };
}

// Masovno brisanje iz alata (po mejl adresama, provera domena). Pretraživač
// šalje id-jeve u delovima od najviše DELETE_CHUNK.

export async function deleteContactsChunk(
  contactIds: number[],
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (
    !Array.isArray(contactIds) ||
    contactIds.length === 0 ||
    contactIds.length > DELETE_CHUNK ||
    !contactIds.every(isId)
  ) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }

  if (!(await removeContacts(contactIds))) {
    return { ok: false, error: "Greška pri brisanju kontakata." };
  }

  revalidateContactPaths();
  return { ok: true };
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

  if (
    !Array.isArray(contactIds) ||
    contactIds.length === 0 ||
    contactIds.length > MAX_BULK ||
    !contactIds.every(isId)
  ) {
    return { ok: false, error: "Neispravan izbor kontakata." };
  }
  if (!isOneOf(status, COMMUNICATION_STATUSES)) {
    return { ok: false, error: "Nepoznat status." };
  }
  if (
    interestTag !== undefined &&
    interestTag !== null &&
    !isOneOf(interestTag, INTEREST_TAGS)
  ) {
    return { ok: false, error: "Nepoznata oznaka." };
  }

  const supabase = createClient();

  for (const contactId of contactIds) {
    const statusOk = await setContactStatus(
      supabase,
      project.id,
      contactId,
      {
        communication_status: status,
        ...(interestTag !== undefined && { interest_tag: interestTag }),
      },
      me.email,
    );

    if (!statusOk) return { ok: false, error: "Greška pri izmeni statusa." };
  }

  revalidateContactPaths();
  for (const contactId of contactIds) {
    revalidatePath(`/contacts/${contactId}`);
  }

  return {
    ok: true,
    message:
      contactIds.length > 1
        ? `Status je izmenjen za ${contactIds.length} kontakata.`
        : "Status je izmenjen.",
  };
}
