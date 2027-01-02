import "server-only";

import type { AdminProject } from "@/components/admin/projects-section";
import type { TrashedContact } from "@/components/contacts/trash-list";
import { getContactCategories } from "@/lib/categories";
import { NOT_NOTE_FILTER, ROLES } from "@/lib/constants";
import { getFollowUpSettings } from "@/lib/follow-up";
import { getInterestTags } from "@/lib/interest-tags";
import { pageParam, param, type SearchParams } from "@/lib/page-param";
import { getActiveProject, getAllProjects, type Project } from "@/lib/projects";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { getTeamNames } from "@/lib/team";
import { isOneOf } from "@/lib/validate";

const PAGE_SIZE = 50;

// Vrsta izmene → početak naziva radnje u bazi
export const AUDIT_FILTERS = [
  { value: "", label: "Sve", prefixes: [] },
  { value: "status", label: "Statusi", prefixes: ["status."] },
  { value: "kontakti", label: "Kontakti", prefixes: ["contact."] },
  { value: "dodele", label: "Dodele", prefixes: ["assignment."] },
  {
    value: "firme",
    label: "Firme",
    prefixes: ["company.", "partnership."],
  },
  {
    value: "mejlovi",
    label: "Mejlovi i kampanje",
    prefixes: ["email.", "campaign."],
  },
  { value: "korisnici", label: "Korisnici", prefixes: ["user."] },
];

export async function loadAuditLog(params: SearchParams) {
  const page = pageParam(params);
  const filter =
    AUDIT_FILTERS.find((f) => f.value === param(params, "vrsta")) ??
    AUDIT_FILTERS[0];
  const supabase = createClient();

  let countQuery = supabase
    .from("audit_log")
    .select("id", { count: "exact", head: true });
  let rowsQuery = supabase.from("audit_log").select("*");
  if (filter.prefixes.length > 0) {
    const condition = filter.prefixes
      .map((prefix) => `action.like.${prefix}*`)
      .join(",");
    countQuery = countQuery.or(condition);
    rowsQuery = rowsQuery.or(condition);
  }

  const [{ count, error }, { data: entries }, names] = await Promise.all([
    countQuery,
    rowsQuery
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    getTeamNames(supabase),
  ]);
  const pageCount = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  // Izmena statusa ili dodele nosi samo id kontakta, pa se ime čita ovde
  const unnamed = [
    ...new Set(
      (entries ?? []).flatMap((e) =>
        e.contact_id && !e.subject ? [e.contact_id] : [],
      ),
    ),
  ];
  const { data: contacts } =
    unnamed.length > 0
      ? await supabase
          .from("contacts")
          .select("id, first_name, last_name, company, email")
          .in("id", unnamed)
      : { data: [] };
  const contactNames = new Map(
    (contacts ?? []).map((c) => [
      c.id,
      [c.first_name, c.last_name].filter(Boolean).join(" ") ||
        c.company ||
        c.email ||
        `Kontakt #${c.id}`,
    ]),
  );
  const items = (entries ?? []).map((entry) => ({
    ...entry,
    subject:
      entry.subject ??
      (entry.contact_id ? (contactNames.get(entry.contact_id) ?? null) : null),
  }));

  return { items, names, filter: filter.value, page, pageCount, error };
}

export async function loadTrash(params: SearchParams) {
  const page = pageParam(params);
  const supabase = createClient();

  const [{ data: contacts }, { count, error }, names] = await Promise.all([
    supabase
      .from("contacts")
      .select(
        "id, first_name, last_name, company, email, deleted_at, deleted_by",
      )
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false })
      .order("id", { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .not("deleted_at", "is", null),
    getTeamNames(supabase),
  ]);
  const pageCount = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));

  // Isti mejl na kontaktu koji nije u korpi: posle vraćanja bi postojala dva
  const emails = (contacts ?? []).flatMap((c) => (c.email ? [c.email] : []));
  const { data: active } = emails.length
    ? await supabase
        .from("contacts")
        .select("id, email")
        .in("email", emails)
        .is("deleted_at", null)
    : { data: [] };
  const duplicates = new Map((active ?? []).map((c) => [c.email, c.id]));

  return {
    contacts: (contacts ?? []).map((contact) => ({
      id: contact.id,
      name:
        [contact.first_name, contact.last_name].filter(Boolean).join(" ") ||
        contact.email ||
        "Bez imena",
      detail:
        [contact.company, contact.email].filter(Boolean).join(" · ") || null,
      deletedAt: contact.deleted_at!,
      deletedBy: contact.deleted_by
        ? (names[contact.deleted_by.toLowerCase()] ?? contact.deleted_by)
        : null,
      duplicateId: contact.email
        ? (duplicates.get(contact.email) ?? null)
        : null,
    })) satisfies TrashedContact[],
    total: count ?? 0,
    page,
    pageCount,
    error,
  };
}

// Šabloni, prilozi, CC/BCC adrese i podsetnici
export async function loadEmailSettings(project: Project) {
  const supabase = createClient();

  const [templatesRes, attachmentsRes, ccRes, followUpSettings] =
    await Promise.all([
      // Šabloni i prilozi pripadaju projektu; CC/BCC adrese i rokovi za
      // follow up su zajednički
      supabase
        .from("email_templates")
        .select("id, name, subject, body")
        .eq("project_id", project.id)
        .order("name", { ascending: true }),
      supabase
        .from("attachment_templates")
        .select("id, name, size_bytes, mime_type")
        .eq("project_id", project.id)
        .order("name", { ascending: true }),
      supabase
        .from("cc_bcc_options")
        .select("id, email, label")
        .order("email", { ascending: true }),
      getFollowUpSettings(supabase),
    ]);

  const error = templatesRes.error ?? attachmentsRes.error ?? ccRes.error;

  if (error) throw new Error(error.message);

  return {
    templates: templatesRes.data ?? [],
    attachments: attachmentsRes.data ?? [],
    ccOptions: ccRes.data ?? [],
    followUpSettings,
  };
}

export async function loadCategoryList() {
  const supabase = createClient();
  const [categories, contacts, table] = await Promise.all([
    getContactCategories(),
    // Koliko kontakata ima koja kategorija — vidi se šta bi brisanje diralo
    fetchAll((from, to) =>
      supabase
        .from("contacts")
        .select("category")
        .not("category", "is", null)
        .is("deleted_at", null)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("contact_categories")
      .select("value", { count: "exact", head: true }),
  ]);

  const counts: Record<string, number> = {};
  for (const row of contacts) {
    if (row.category) counts[row.category] = (counts[row.category] ?? 0) + 1;
  }

  return { items: categories, counts, tableError: table.error };
}

export async function loadTagList() {
  const supabase = createClient();
  const [tags, rows, table] = await Promise.all([
    getInterestTags(),
    // Koliko kontakata ima koju oznaku — vidi se šta bi brisanje diralo
    fetchAll((from, to) =>
      supabase
        .from("contact_status")
        .select("interest_tag, contact_id, contacts!inner(id)")
        .not("interest_tag", "is", null)
        .is("contacts.deleted_at", null)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("interest_tags")
      .select("value", { count: "exact", head: true }),
  ]);

  // Isti kontakt može imati oznaku na više projekata; broji se jednom
  const contacts = new Map<string, Set<number | null>>();
  for (const row of rows) {
    if (!row.interest_tag) continue;
    const ids = contacts.get(row.interest_tag) ?? new Set();
    contacts.set(row.interest_tag, ids.add(row.contact_id));
  }
  const counts = Object.fromEntries(
    [...contacts].map(([value, ids]) => [value, ids.size]),
  );

  return { items: tags, counts, tableError: table.error };
}

export async function loadProjectList() {
  const [projects, active] = await Promise.all([
    getAllProjects(),
    getActiveProject(),
  ]);

  const supabase = createClient();

  // Koliko je na kom projektu upisano — po tome se vidi da li se projekat
  // uopšte može obrisati
  const rows: AdminProject[] = await Promise.all(
    projects.map(async (project) => {
      const [assignments, interactions, emails] = await Promise.all([
        supabase
          .from("assignments")
          .select("id", { count: "exact", head: true })
          .eq("project_id", project.id),
        // Beleške nisu kontaktiranje — isto pravilo kao svuda u analitici
        supabase
          .from("interactions")
          .select("id", { count: "exact", head: true })
          .eq("project_id", project.id)
          .or(NOT_NOTE_FILTER),
        supabase
          .from("emails")
          .select("id", { count: "exact", head: true })
          .eq("project_id", project.id),
      ]);

      return {
        ...project,
        assignments: assignments.count ?? 0,
        interactions: interactions.count ?? 0,
        emails: emails.count ?? 0,
      };
    }),
  );

  return { projects: rows, active };
}

export async function loadUsers() {
  const supabase = createClient();
  const { data: users, error } = await supabase
    .from("users")
    .select("id, email, full_name, role, created_at")
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);

  // Nalozi na čekanju idu na vrh da ih admin odmah primeti; uloga može
  // biti i '' i null (default kolone je ''), oba znače "na čekanju"
  const hasRole = (role: string | null) => !!role && isOneOf(role, ROLES);
  const sorted = [...(users ?? [])].sort(
    (a, b) => Number(hasRole(a.role)) - Number(hasRole(b.role)),
  );

  return sorted;
}
