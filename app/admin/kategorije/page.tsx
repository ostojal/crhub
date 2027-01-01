import { LabelListSection } from "@/components/admin/label-list-section";
import { getContactCategories } from "@/lib/categories";
import { requireRole } from "@/lib/dal";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";

export default async function AdminCategoriesPage() {
  await requireRole("admin");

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

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">
        Kategorije kontakata
      </h1>
      <p className="mb-6 text-sm text-foreground/60">
        Kategorije važe za sve projekte. Redosled ovde je redosled u filterima i
        padajućim menijima.
      </p>

      {table.error ? (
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
