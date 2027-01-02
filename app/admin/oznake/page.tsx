import { loadTagList } from "@/lib/screens/admin";
import { LabelListSection } from "@/components/admin/label-list-section";
import { requireRole } from "@/lib/dal";
import { INTEREST_TAG_LIST } from "@/lib/interest-tags";

export default async function AdminInterestTagsPage() {
  await requireRole("admin");
  const { items: tags, counts, tableError } = await loadTagList();

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">
        Oznake interesovanja
      </h1>
      <p className="mb-6 text-sm text-foreground/60">
        Spisak je isti za sve projekte, a oznaka na kontaktu važi za projekat na
        kom je dodeljena. Novu oznaku možeš da upišeš i direktno na kontaktu.
      </p>

      {tableError ? (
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
