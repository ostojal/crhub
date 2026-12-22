import { TrashList } from "@/components/contacts/trash-list";
import { Pager } from "@/components/pager";
import { requireRole } from "@/lib/dal";
import { pageParam, type SearchParams } from "@/lib/page-param";
import { createClient } from "@/lib/supabase/server";
import { getTeamNames } from "@/lib/team";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Korpa" };

const PAGE_SIZE = 50;

export default async function TrashPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireRole("admin");
  const page = pageParam(await searchParams);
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
  const href = (p: number) => `/admin/korpa${p > 1 ? `?page=${p}` : ""}`;
  if (!error && page > pageCount) redirect(href(pageCount));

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
        <TrashList
          key={page}
          total={count ?? 0}
          contacts={(contacts ?? []).map((contact) => ({
            id: contact.id,
            name:
              [contact.first_name, contact.last_name]
                .filter(Boolean)
                .join(" ") ||
              contact.email ||
              "Bez imena",
            detail:
              [contact.company, contact.email].filter(Boolean).join(" · ") ||
              null,
            deletedAt: contact.deleted_at!,
            deletedBy: contact.deleted_by
              ? (names[contact.deleted_by.toLowerCase()] ?? contact.deleted_by)
              : null,
            duplicateId: contact.email
              ? (duplicates.get(contact.email) ?? null)
              : null,
          }))}
        />
      )}
      <Pager page={page} pageCount={pageCount} href={href} />
    </div>
  );
}
