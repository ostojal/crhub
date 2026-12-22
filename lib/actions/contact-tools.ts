"use server";

import { getContactCategories } from "@/lib/categories";
import {
  MAX_EMAILS_PER_LOOKUP,
  MX_CHUNK,
  emailFieldKey,
  isDomain,
} from "@/lib/contacts/email-tools";
import { checkProjectRole, checkRole } from "@/lib/dal";
import { isoDay } from "@/lib/dates";
import { checkMailDomains, type MailDomainStatus } from "@/lib/email/mx";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";

const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";

// --- Izvoz u CSV ---

type ExportRow = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  company: string | null;
  job_title: string | null;
  phone: string | null;
  mobile_phone: string | null;
  city: string | null;
  category: string | null;
  notes: string | null;
  gender: string | null;
  vocative: string | null;
  created_at: string;
  contact_status: {
    communication_status: string | null;
    updated_at: string | null;
  }[];
  assignments: { users: { full_name: string | null } | null }[];
};

// Zaglavlja se poklapaju sa nazivima koje uvoz sam prepoznaje, pa se izvezen
// fajl može uvesti nazad bez ručnog mapiranja kolona.
const EXPORT_HEADERS = [
  "Ime",
  "Prezime",
  "Email",
  "Kompanija",
  "Pozicija",
  "Telefon",
  "Mobilni",
  "Grad",
  "Kategorija",
  "Beleška",
  "Pol",
  "Vokativ",
];

function csvCell(value: string | null | undefined): string {
  let text = (value ?? "").replace(/\r\n?/g, "\n");
  // Excel bi vrednost koja počinje sa = @ (ili + - pa ne-cifra) izvršio kao
  // formulu; brojevi telefona tipa "+381 …" ostaju netaknuti
  if (/^[=@\t]/.test(text) || /^[+-][^\d\s(]/.test(text)) text = `'${text}`;
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function exportContactsCsv(): Promise<
  | { ok: true; csv: string; count: number; fileName: string }
  | { ok: false; error: string }
> {
  const access = await checkProjectRole("admin");
  if (!access.ok) return access;
  const { project } = access;

  const supabase = createClient();
  let rows: ExportRow[];
  try {
    rows = await fetchAll<ExportRow>(
      (from, to) =>
        supabase
          .from("contacts")
          .select(
            "id, first_name, last_name, email, company, job_title, phone, mobile_phone, city, category, notes, gender, vocative, created_at, contact_status(communication_status, updated_at), assignments(users(full_name))",
          )
          .eq("contact_status.project_id", project.id)
          .eq("assignments.project_id", project.id)
          .is("deleted_at", null)
          .order("id")
          .range(from, to) as unknown as PromiseLike<{
          data: ExportRow[] | null;
          error: { message: string } | null;
        }>,
    );
  } catch {
    return { ok: false, error: "Greška pri čitanju kontakata." };
  }

  const categories = await getContactCategories();
  const categoryLabel = new Map(categories.map((c) => [c.value, c.label]));

  const headers = [
    ...EXPORT_HEADERS,
    `Status (${project.name})`,
    `Dodeljeno (${project.name})`,
    "Dodato",
  ];

  const lines = rows.map((row) => {
    const status = [...(row.contact_status ?? [])].sort((a, b) =>
      (b.updated_at ?? "").localeCompare(a.updated_at ?? ""),
    )[0];
    const assignees = (row.assignments ?? [])
      .map((a) => a.users?.full_name)
      .filter(Boolean)
      .join(", ");

    return [
      row.first_name,
      row.last_name,
      row.email,
      row.company,
      row.job_title,
      row.phone,
      row.mobile_phone,
      row.city,
      row.category ? (categoryLabel.get(row.category) ?? row.category) : "",
      row.notes,
      row.gender === "m" ? "m" : row.gender === "f" ? "ž" : "",
      row.vocative,
      status?.communication_status ?? "Nije kontaktiran",
      assignees,
      row.created_at ? isoDay(row.created_at) : "",
    ]
      .map(csvCell)
      .join(",");
  });

  // BOM da bi Excel prepoznao UTF-8 (č, ć, ž, š, đ)
  const csv = `﻿${[headers.map(csvCell).join(","), ...lines].join("\r\n")}\r\n`;

  return {
    ok: true,
    csv,
    count: rows.length,
    fileName: `kontakti-${isoDay()}.csv`,
  };
}

// --- Kontakti sa mejlom (za proveru domena i brisanje po mejlu) ---

export type ContactEmailEntry = {
  id: number;
  email: string;
  name: string;
  company: string | null;
};

type EmailRow = {
  id: number;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
};

async function loadContactEmails(): Promise<ContactEmailEntry[]> {
  const supabase = createClient();
  const rows = await fetchAll<EmailRow>((from, to) =>
    supabase
      .from("contacts")
      .select("id, email, first_name, last_name, company")
      .not("email", "is", null)
      .neq("email", "")
      .is("deleted_at", null)
      .order("id")
      .range(from, to),
  );

  return rows
    .map((row) => ({
      id: row.id,
      email: (row.email ?? "").trim().toLowerCase(),
      name: [row.first_name, row.last_name].filter(Boolean).join(" "),
      company: row.company || null,
    }))
    .filter((row) => row.email);
}

export async function getContactEmails(): Promise<
  { ok: true; contacts: ContactEmailEntry[] } | { ok: false; error: string }
> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  try {
    return { ok: true, contacts: await loadContactEmails() };
  } catch {
    return { ok: false, error: "Greška pri čitanju kontakata." };
  }
}

// --- Provera domena (DNS / MX) ---

export async function checkEmailDomains(
  domains: string[],
): Promise<
  | { ok: true; results: Record<string, MailDomainStatus> }
  | { ok: false; error: string }
> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (
    !Array.isArray(domains) ||
    domains.length === 0 ||
    domains.length > MX_CHUNK ||
    !domains.every((d) => typeof d === "string" && isDomain(d))
  ) {
    return { ok: false, error: "Neispravan spisak domena." };
  }

  return {
    ok: true,
    results: await checkMailDomains([...new Set(domains)], 20),
  };
}

// --- Brisanje po mejl adresama: prvo pronalaženje ---

export async function findContactsByEmails(
  emails: string[],
): Promise<
  | { ok: true; matches: ContactEmailEntry[]; notFound: string[] }
  | { ok: false; error: string }
> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (
    !Array.isArray(emails) ||
    emails.length === 0 ||
    emails.length > MAX_EMAILS_PER_LOOKUP ||
    !emails.every((e) => typeof e === "string" && e.length <= 200)
  ) {
    return { ok: false, error: "Neispravan spisak adresa." };
  }

  // Ključ → red kako ga je korisnik uneo (za spisak nepronađenih)
  const wanted = new Map(emails.map((e) => [emailFieldKey(e), e.trim()]));
  wanted.delete("");

  let contacts: ContactEmailEntry[];
  try {
    contacts = await loadContactEmails();
  } catch {
    return { ok: false, error: "Greška pri čitanju kontakata." };
  }

  // Ista adresa može biti na više kontakata (duplikati) — brišu se svi
  const matches = contacts.filter((c) => wanted.has(emailFieldKey(c.email)));
  const found = new Set(matches.map((c) => emailFieldKey(c.email)));
  const notFound = [...wanted]
    .filter(([key]) => !found.has(key))
    .map(([, line]) => line);

  return { ok: true, matches, notFound };
}
