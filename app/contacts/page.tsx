import type {
  AssigneeOption,
  ContactRow,
} from "@/components/contacts-table/columns";
import { ContactsTable } from "@/components/contacts-table/contacts-table";
import { CONTACT_CATEGORIES } from "@/lib/constants";
import { applyFilter, createSearchFilter } from "@/lib/create-search-filter";
import { requireRole } from "@/lib/dal";
import { getPendingEmailContactIds } from "@/lib/email/status";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { isOneOf } from "@/lib/validate";

const PAGE_SIZE = 25;

// Urednik vidi kontakt u istom obimu kao admin — bez toga ne bi mogao ni da
// mu pošalje mejl. Razlika je u izmenama: dodavanje, izmena i brisanje
// kontakta ostaju adminu (vidi `viewer` niže).
const CONTACT_SELECT =
  "*, contact_status(communication_status, interest_tag, updated_at), assignments(user_id, users(id, full_name))";

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: number;
    sort?: string;
    q?: string;
    category?: string;
  }>;
}) {
  const me = await requireRole("admin", "editor");
  const project = await requireActiveProject();

  const { page, sort, q, category } = await searchParams;

  const supabase = createClient();

  const query = supabase.from("contacts").select(CONTACT_SELECT);

  // Kontakti su zajednički, ali dodela i status pripadaju projektu — bez
  // ovih filtera bi se u GreenTour-u video rad na DigiHack-u
  query.eq("assignments.project_id", project.id);
  query.eq("contact_status.project_id", project.id);

  const countQuery = supabase.from("contacts").select("id", {
    count: "exact",
    head: true,
  });

  // "bez" su kontakti bez kategorije; nepoznata vrednost se ignoriše
  if (category === "bez") {
    query.is("category", null);
    countQuery.is("category", null);
  } else if (category && isOneOf(category, CONTACT_CATEGORIES)) {
    query.eq("category", category);
    countQuery.eq("category", category);
  }

  const searchFilter = createSearchFilter(q?.trim());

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

  query.range(((page ?? 1) - 1) * PAGE_SIZE, (page ?? 1) * PAGE_SIZE - 1);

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

  if (error) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <p className="text-sm text-red-500">
          Greška pri učitavanju kontakata: {error.message}
        </p>
      </div>
    );
  }

  const rows = (contacts ?? []) as unknown as ContactRow[];

  // Kontakti sa mejlom koji čeka slanje — status im se prikazuje kao
  // "Zakazano"
  const pending = await getPendingEmailContactIds(
    supabase,
    project.id,
    rows.map((row) => row.id),
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <h1 className="text-xl font-semibold text-foreground">Kontakti</h1>
      <p className="mb-6 text-sm text-foreground/60">
        Dodele i statusi važe za projekat {project.name}.
      </p>

      <ContactsTable
        contacts={rows.map((row) => ({
          ...row,
          email_pending: pending.has(row.id),
        }))}
        contactsCount={count ?? 0}
        viewer={me.role as "admin" | "editor"}
        assignees={(assignees ?? []) as AssigneeOption[]}
        campaigns={campaigns ?? []}
      />
    </div>
  );
}
