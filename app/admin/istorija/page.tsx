import { AuditList } from "@/components/audit/audit-list";
import { Pager } from "@/components/pager";
import { requireRole } from "@/lib/dal";
import { pageParam, param, type SearchParams } from "@/lib/page-param";
import { createClient } from "@/lib/supabase/server";
import { getTeamNames } from "@/lib/team";
import { cn } from "@/lib/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Istorija izmena" };

const PAGE_SIZE = 50;

// Vrsta izmene → početak naziva radnje u bazi
const FILTERS = [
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

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireRole("admin");
  const params = await searchParams;
  const page = pageParam(params);
  const filter =
    FILTERS.find((f) => f.value === param(params, "vrsta")) ?? FILTERS[0];

  const supabase = createClient();
  const href = (target: number, kind = filter.value) => {
    const query = new URLSearchParams();
    if (kind) query.set("vrsta", kind);
    if (target > 1) query.set("page", String(target));
    return `/admin/istorija${query.size ? `?${query}` : ""}`;
  };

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
  if (!error && page > pageCount) redirect(href(pageCount));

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

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">
        Istorija izmena
      </h1>
      <p className="mb-4 text-sm text-foreground/60">
        Ko je šta promenio i kada, na svim projektima. „sistem” su izmene koje
        je aplikacija napravila sama.
      </p>

      <nav aria-label="Vrsta izmene" className="mb-6 flex flex-wrap gap-1.5">
        {FILTERS.map((item) => (
          <Link
            key={item.value}
            href={href(1, item.value)}
            aria-current={item === filter ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm transition-colors pointer-coarse:py-2",
              item === filter
                ? "border-primary bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      {error ? (
        <p className="text-sm text-destructive">
          Istorija nije učitana. Osveži stranu.
        </p>
      ) : (
        <AuditList entries={items} showSubject names={names} />
      )}
      <Pager page={page} pageCount={pageCount} href={(p) => href(p)} />
    </div>
  );
}
