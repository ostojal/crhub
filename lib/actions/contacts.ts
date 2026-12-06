"use server";

import {
  COMMUNICATION_STATUSES,
  CONTACT_CATEGORIES,
  INTEREST_TAGS,
} from "@/lib/constants";
import { setContactStatus } from "@/lib/contact-status";
import { checkProjectRole, checkRole } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { parseGender } from "@/lib/email/salutation";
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

function parseContactInput(input: ContactInput): ParsedContact {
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
  if (rawCategory && !isOneOf(rawCategory, CONTACT_CATEGORIES)) {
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

  const parsed = parseContactInput(input);
  if (!parsed.ok) return parsed;

  const supabase = createClient();
  const { error } = await supabase.from("contacts").insert(parsed.row);

  if (error) return { ok: false, error: "Greška pri dodavanju kontakta." };

  revalidateContactPaths();
  return { ok: true, message: "Kontakt je dodat." };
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

  const parsed = parseContactInput(input);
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

  const supabase = createClient();

  // Prvo deca (nema kaskadnog brisanja u šemi), pa sami kontakti
  for (const table of [
    "interactions",
    "assignments",
    "contact_status",
  ] as const) {
    const { error } = await supabase
      .from(table)
      .delete()
      .in("contact_id", contactIds);

    if (error) return { ok: false, error: "Greška pri brisanju kontakata." };
  }

  const { error } = await supabase
    .from("contacts")
    .delete()
    .in("id", contactIds);

  if (error) return { ok: false, error: "Greška pri brisanju kontakata." };

  revalidateContactPaths();
  return { ok: true, message: `Obrisano kontakata: ${contactIds.length}.` };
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
