import { ContactsTable } from "@/components/contacts-table/contacts-table";
import { PageRefresh } from "@/components/page-refresh";
import { getContactCategories } from "@/lib/categories";
import { requireRole } from "@/lib/dal";
import { getInterestTags } from "@/lib/interest-tags";
import { param, type SearchParams } from "@/lib/page-param";
import { requireActiveProject } from "@/lib/projects";
import { loadContactsList } from "@/lib/screens/contacts";
import { redirect } from "next/navigation";

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  // Kategorije i oznake ne zavise od korisnika i projekta, pa se učitavaju uz njih
  void getContactCategories();
  void getInterestTags();
  const me = await requireRole("admin", "editor");
  const project = await requireActiveProject();

  const params = await searchParams;
  const list = await loadContactsList(project, params).catch(
    (error: Error) => error,
  );

  if (list instanceof Error) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <p className="text-sm text-red-500">
          Greška pri učitavanju kontakata: {list.message}
        </p>
      </div>
    );
  }

  // Strana van opsega (stara veza, obrisani kontakti) vodi na poslednju
  if (list.page > list.pageCount) {
    const next = new URLSearchParams();
    for (const key of ["sort", "q", "category", "status", "assignee"]) {
      const value = param(params, key);
      if (value) next.set(key, value);
    }
    if (list.pageCount > 1) next.set("page", String(list.pageCount));
    redirect(`/contacts${next.size ? `?${next}` : ""}`);
  }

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
        contacts={list.contacts}
        contactsCount={list.count}
        viewer={me.role as "admin" | "editor"}
        assignees={list.assignees}
        campaigns={list.campaigns}
        categories={list.categories}
        tags={list.tags}
      />
    </div>
  );
}
