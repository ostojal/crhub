import { AUDIT_FILTERS, loadAuditLog } from "@/lib/screens/admin";
import { AuditList } from "@/components/audit/audit-list";
import { Pager } from "@/components/pager";
import { requireRole } from "@/lib/dal";
import { type SearchParams } from "@/lib/page-param";
import { cn } from "@/lib/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Istorija izmena" };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireRole("admin");
  const { items, names, filter, page, pageCount, error } = await loadAuditLog(
    await searchParams,
  );
  const href = (target: number, kind = filter) => {
    const query = new URLSearchParams();
    if (kind) query.set("vrsta", kind);
    if (target > 1) query.set("page", String(target));
    return `/admin/istorija${query.size ? `?${query}` : ""}`;
  };

  if (!error && page > pageCount) redirect(href(pageCount));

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
        {AUDIT_FILTERS.map((item) => (
          <Link
            key={item.value}
            href={href(1, item.value)}
            aria-current={item.value === filter ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm transition-colors pointer-coarse:py-2",
              item.value === filter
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
