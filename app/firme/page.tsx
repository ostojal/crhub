import { CompanyBoard } from "@/components/companies/company-board";
import { CompanyListSearch } from "@/components/companies/company-list-search";
import { DuplicateGroups } from "@/components/companies/duplicate-groups";
import { StageBadge } from "@/components/companies/stage-badge";
import { Pager } from "@/components/pager";
import { loadBoard, loadCompanies, loadDuplicates } from "@/lib/companies/load";
import { formatMoney } from "@/lib/companies/stages";
import { requireRole } from "@/lib/dal";
import { pageParam, param, type SearchParams } from "@/lib/page-param";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Firme" };

const PAGE_SIZE = 50;

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const me = await requireRole("admin", "editor");
  const project = await requireActiveProject();
  const params = await searchParams;

  // Spajanje menja podatke kontakata, pa ga vidi samo admin
  const tabs = [
    { value: "", label: "Tabla" },
    { value: "spisak", label: "Sve firme" },
    ...(me.role === "admin"
      ? [{ value: "duplikati", label: "Duplikati" }]
      : []),
  ];
  const view =
    tabs.find((tab) => tab.value === param(params, "prikaz"))?.value ?? "";

  return (
    <div className="mx-auto w-full max-w-[96rem] px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">Firme</h1>
      <p className="mb-4 text-sm text-foreground/60">
        {view === "duplikati"
          ? "Verovatni duplikati. Proveri pre spajanja: ista imena ne znače uvek istu firmu ili osobu."
          : `Partnerstva na projektu ${project.name}: dokle je koja firma stigla i koliko vredi.`}
      </p>

      <nav aria-label="Prikaz" className="mb-4 flex flex-wrap gap-1.5">
        {tabs.map((tab) => (
          <Link
            key={tab.value}
            href={tab.value ? `/firme?prikaz=${tab.value}` : "/firme"}
            aria-current={tab.value === view ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm transition-colors pointer-coarse:py-2",
              tab.value === view
                ? "border-primary bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      {view === "duplikati" ? (
        <Duplicates />
      ) : view === "spisak" ? (
        <List
          projectId={project.id}
          search={(param(params, "q") ?? "").trim().slice(0, 100)}
          page={pageParam(params)}
        />
      ) : (
        <CompanyBoard
          key={project.id}
          projectId={project.id}
          cards={await loadBoard(createClient(), project.id)}
        />
      )}
    </div>
  );
}

async function Duplicates() {
  const { companies, contacts } = await loadDuplicates(createClient());

  return (
    <div className="grid items-start gap-8 lg:grid-cols-2">
      <section className="min-w-0">
        <h2 className="mb-3 font-medium">Firme ({companies.length})</h2>
        <DuplicateGroups kind="companies" groups={companies} />
      </section>
      <section className="min-w-0">
        <h2 className="mb-3 font-medium">Kontakti ({contacts.length})</h2>
        <DuplicateGroups kind="contacts" groups={contacts} />
      </section>
    </div>
  );
}

async function List({
  projectId,
  search,
  page,
}: {
  projectId: number;
  search: string;
  page: number;
}) {
  const companies = await loadCompanies(createClient(), projectId, search);
  const pageCount = Math.max(1, Math.ceil(companies.length / PAGE_SIZE));
  const href = (target: number) => {
    const query = new URLSearchParams({ prikaz: "spisak" });
    if (search) query.set("q", search);
    if (target > 1) query.set("page", String(target));
    return `/firme?${query}`;
  };
  if (page > pageCount) redirect(href(pageCount));

  return (
    <div className="max-w-4xl">
      <CompanyListSearch initial={search} />
      <p className="mb-2 text-sm text-muted-foreground tabular-nums">
        Firmi: {companies.length}
      </p>
      {companies.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {search
            ? "Nema firme za ovu pretragu."
            : "Još nema firmi. Nastaju same kad na kontakt upišeš naziv firme."}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {companies
            .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
            .map((company) => (
              <li key={company.id}>
                <Link
                  href={`/firme/${encodeURIComponent(company.name)}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm transition-colors hover:bg-muted/60"
                >
                  <span className="min-w-0 basis-full font-medium break-words sm:flex-1 sm:basis-0">
                    {company.name}
                  </span>
                  {company.city && (
                    <span className="text-muted-foreground">
                      {company.city}
                    </span>
                  )}
                  <span className="text-muted-foreground tabular-nums">
                    kontakata: {company.contacts}
                  </span>
                  {company.value !== null && (
                    <span className="font-medium tabular-nums">
                      {formatMoney(company.value, company.currency)}
                    </span>
                  )}
                  {company.stage && <StageBadge stage={company.stage} />}
                </Link>
              </li>
            ))}
        </ul>
      )}
      <Pager page={page} pageCount={pageCount} href={href} />
    </div>
  );
}
