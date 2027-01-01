import { LabelListSection } from "@/components/admin/label-list-section";
import { requireRole } from "@/lib/dal";
import { getInterestTags, INTEREST_TAG_LIST } from "@/lib/interest-tags";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";

export default async function AdminInterestTagsPage() {
  await requireRole("admin");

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

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">
        Oznake interesovanja
      </h1>
      <p className="mb-6 text-sm text-foreground/60">
        Spisak je isti za sve projekte, a oznaka na kontaktu važi za projekat na
        kom je dodeljena. Novu oznaku možeš da upišeš i direktno na kontaktu.
      </p>

      {table.error ? (
        <p className="rounded-md border border-destructive/40 p-4 text-sm">
          Za dodavanje oznaka pokreni <code>{INTEREST_TAG_LIST.script}</code> u
          Supabase SQL editoru. Do tada važe dve početne oznake.
        </p>
      ) : (
        <LabelListSection kind="tag" items={tags} counts={counts} />
      )}
    </div>
  );
}
