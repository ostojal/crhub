import type {
  AssigneeOption,
  ContactRow,
} from "@/components/contacts-table/columns";
import { ContactsTable } from "@/components/contacts-table/contacts-table";
import { PageRefresh } from "@/components/page-refresh";
import { getContactCategories } from "@/lib/categories";
import { COMMUNICATION_STATUSES } from "@/lib/constants";
import {
  applyFilter,
  createSearchFilter,
  type StatusCondition,
} from "@/lib/create-search-filter";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { requireRole } from "@/lib/dal";
import { CONTACTS_PAGE_SIZE as PAGE_SIZE } from "@/lib/contacts/page-size";
import { getPendingEmailContactIds } from "@/lib/email/status";
import { getInterestTags } from "@/lib/interest-tags";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { isOneOf } from "@/lib/validate";
import { redirect } from "next/navigation";

// Urednik vidi kontakt u istom obimu kao admin — bez toga ne bi mogao ni da
// mu pošalje mejl. Razlika je u izmenama: dodavanje, izmena i brisanje
// kontakta ostaju adminu (vidi `viewer` niže).
const CONTACT_SELECT =
  "*, contact_status(communication_status, interest_tag, updated_at), assignments(user_id, users(id, full_name))";

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Kategorije i oznake ne zavise od korisnika i projekta, pa se učitavaju uz njih
  void getContactCategories();
  void getInterestTags();
  const me = await requireRole("admin", "editor");
  const project = await requireActiveProject();

  const params = await searchParams;
  // Ponovljen parametar (?q=a&q=b) stiže kao niz — uzima se prvi
  const param = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const [sort, q, category, status, assignee] = [
    param("sort"),
    param("q"),
    param("category"),
    param("status"),
    param("assignee"),
  ];
  const pageParam = Number(param("page") ?? 1);
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;

  const supabase = createClient();
  const [categories, tags] = await Promise.all([
    getContactCategories(),
    getInterestTags(),
  ]);

  // Filteri po statusu i dodeli rade preko dodatnih, filtriranih ugnežđenih
  // upita (alias sf/af) — prikazani status i dodela ostaju netaknuti.
  // "Nije kontaktiran" = kontakt nema nijedan status osim tog na projektu
  // (ni red u contact_status), pa se traži odsustvo ostalih statusa.
  const statusFilter =
    status && isOneOf(status, COMMUNICATION_STATUSES) ? status : null;
  const assigneeId = Number(assignee);
  const assigneeFilter =
    assignee === "none" || assignee === "any"
      ? assignee
      : Number.isInteger(assigneeId) && assigneeId > 0
        ? assigneeId
        : null;

  const statusConditions: StatusCondition[] = [];
  const searchFilter = createSearchFilter(q?.trim(), statusConditions);

  const embeds = [
    ...statusConditions.map(({ alias }) => `${alias}:contact_status(id)`),
    statusFilter === "Nije kontaktiran"
      ? "sf:contact_status(id)"
      : statusFilter
        ? "sf:contact_status!inner(id)"
        : null,
    assigneeFilter === "none"
      ? "af:assignments(id)"
      : assigneeFilter !== null
        ? "af:assignments!inner(id)"
        : null,
  ].filter(Boolean);
  const extra = embeds.length ? `, ${embeds.join(", ")}` : "";

  const query = supabase.from("contacts").select(`${CONTACT_SELECT}${extra}`);

  // Kontakti su zajednički, ali dodela i status pripadaju projektu — bez
  // ovih filtera bi se u GreenTour-u video rad na DigiHack-u
  query.eq("assignments.project_id", project.id);
  query.eq("contact_status.project_id", project.id);

  const countQuery = supabase.from("contacts").select(`id${extra}`, {
    count: "exact",
    head: true,
  });

  for (const builder of [query, countQuery]) {
    builder.is("deleted_at", null);

    for (const { alias, statuses } of statusConditions) {
      builder
        .eq(`${alias}.project_id`, project.id)
        .in(`${alias}.communication_status`, statuses);
    }

    if (statusFilter === "Nije kontaktiran") {
      builder
        .eq("sf.project_id", project.id)
        .neq("sf.communication_status", "Nije kontaktiran")
        .is("sf", null);
    } else if (statusFilter) {
      builder
        .eq("sf.project_id", project.id)
        .eq("sf.communication_status", statusFilter);
    }

    if (assigneeFilter !== null) {
      builder.eq("af.project_id", project.id);
      if (assigneeFilter === "none") builder.is("af", null);
      else if (typeof assigneeFilter === "number") {
        builder.eq("af.user_id", assigneeFilter);
      }
    }
  }

  // "bez" su kontakti bez kategorije; nepoznata vrednost se ignoriše
  if (category === "bez") {
    query.is("category", null);
    countQuery.is("category", null);
  } else if (category && categories.some((c) => c.value === category)) {
    query.eq("category", category);
    countQuery.eq("category", category);
  }

  if (searchFilter) {
    applyFilter(query, searchFilter);
    applyFilter(countQuery, searchFilter);
  }

  // Najnoviji status prvi, da [0] uvek bude aktuelan red
  query.order("updated_at", {
    referencedTable: "contact_status",
    ascending: false,
  });

  const [sortId, sortOrder] = (sort ?? "").split(":");
  const asc = sortOrder !== "desc";
  const sortable = ["name", "company", "job_title", "city", "created_at"];

  if (sortId && sortable.includes(sortId)) {
    if (sortId === "name") {
      query
        .order("first_name", { ascending: asc })
        .order("last_name", { ascending: asc });
    } else {
      query.order(sortId, { ascending: asc });
    }
  } else {
    // Podrazumevano abecedno po firmi (kontakti bez firme idu na kraj)
    query.order("company", { ascending: true });
  }

  // Stabilna paginacija kad primarna kolona ima ponovljene vrednosti
  query.order("id", { ascending: true });

  query.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  // Tri nezavisna upita idu paralelno — jedno kruženje do baze umesto tri
  const assigneesQuery = supabase
    .from("users")
    .select("id, full_name, email")
    .eq("role", "user")
    .order("full_name", { ascending: true });

  // Kampanje u koje se izabrani kontakti mogu dodati (završene se ne nude)
  const campaignsQuery = supabase
    .from("campaigns")
    .select("id, name")
    .eq("project_id", project.id)
    .in("status", ["draft", "active", "paused"])
    .order("created_at", { ascending: false });

  const [
    { data: contacts, error },
    { count },
    { data: assignees },
    { data: campaigns },
  ] = await Promise.all([query, countQuery, assigneesQuery, campaignsQuery]);

  // Strana van opsega (stara veza, obrisani kontakti) vodi na poslednju
  const lastPage = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  if (page > lastPage && count !== null) {
    const next = new URLSearchParams();
    for (const key of ["sort", "q", "category", "status", "assignee"]) {
      const value = param(key);
      if (value) next.set(key, value);
    }
    if (lastPage > 1) next.set("page", String(lastPage));
    redirect(`/contacts${next.size ? `?${next}` : ""}`);
  }

  if (error) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <p className="text-sm text-red-500">
          Greška pri učitavanju kontakata: {error.message}
        </p>
      </div>
    );
  }

  const rows = (contacts ?? []) as unknown as ContactRow[];

  // Kontakti sa mejlom koji čeka slanje — status im se prikazuje kao
  // "Zakazano"
  const [pending, blocked] = await Promise.all([
    getPendingEmailContactIds(
      supabase,
      project.id,
      rows.map((row) => row.id),
    ),
    findBlocked(
      supabase,
      rows.map((row) => row.email),
    ),
  ]);

  return (
    <div className="mx-auto w-full max-w-[96rem] px-4 py-6 sm:py-8">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2 sm:mb-6">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-foreground">Kontakti</h1>
          <p className="text-sm text-foreground/60">
            Dodele i statusi važe za projekat {project.name}.
          </p>
        </div>
        <PageRefresh />
      </div>

      <ContactsTable
        contacts={rows.map((row) => ({
          ...row,
          email_pending: pending.has(row.id),
          email_blocked:
            blocked.get(row.email?.trim().toLowerCase() ?? "")?.reason ?? null,
        }))}
        contactsCount={count ?? 0}
        viewer={me.role as "admin" | "editor"}
        assignees={(assignees ?? []) as AssigneeOption[]}
        campaigns={campaigns ?? []}
        categories={categories}
        tags={tags}
      />
    </div>
  );
}
