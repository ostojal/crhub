import { loadCategoryList } from "@/lib/screens/admin";
import { LabelListSection } from "@/components/admin/label-list-section";
import { requireRole } from "@/lib/dal";

export default async function AdminCategoriesPage() {
  await requireRole("admin");
  const { items: categories, counts, tableError } = await loadCategoryList();

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">
        Kategorije kontakata
      </h1>
      <p className="mb-6 text-sm text-foreground/60">
        Kategorije važe za sve projekte. Redosled ovde je redosled u filterima i
        padajućim menijima.
      </p>

      {tableError ? (
        <p className="rounded-md border border-destructive/40 p-4 text-sm">
          Za dodavanje kategorija pokreni{" "}
          <code>db/contacts-categories.sql</code> u Supabase SQL editoru. Do
          tada važe tri početne kategorije.
        </p>
      ) : (
        <LabelListSection kind="category" items={categories} counts={counts} />
      )}
    </div>
  );
}
