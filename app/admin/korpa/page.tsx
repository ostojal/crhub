import { loadTrash } from "@/lib/screens/admin";
import { TrashList } from "@/components/contacts/trash-list";
import { Pager } from "@/components/pager";
import { requireRole } from "@/lib/dal";
import { type SearchParams } from "@/lib/page-param";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Korpa" };

export default async function TrashPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireRole("admin");
  const { contacts, total, page, pageCount, error } = await loadTrash(
    await searchParams,
  );

  const href = (p: number) => `/admin/korpa${p > 1 ? `?page=${p}` : ""}`;
  if (!error && page > pageCount) redirect(href(pageCount));

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">Korpa</h1>
      <p className="mb-6 text-sm text-foreground/60">
        Obrisani kontakti čekaju ovde dok ih ne vratiš ili trajno obrišeš. Ništa
        se ne briše samo od sebe.
      </p>

      {error ? (
        <p className="text-sm text-destructive">
          Korpa nije učitana. Osveži stranu.
        </p>
      ) : (
        <TrashList key={page} total={total} contacts={contacts} />
      )}
      <Pager page={page} pageCount={pageCount} href={href} />
    </div>
  );
}
