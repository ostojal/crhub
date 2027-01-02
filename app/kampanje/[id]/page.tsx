import {
  findCampaign,
  loadCampaignLeads,
  loadCampaignOverview,
  loadCampaignSequence,
  loadCampaignSettings,
} from "@/lib/screens/campaigns";
import { describeWindow } from "@/lib/campaigns/time";
import { CampaignActions } from "@/components/campaigns/campaign-actions";
import { CampaignOverview } from "@/components/campaigns/campaign-overview";
import { CampaignSettingsForm } from "@/components/campaigns/campaign-settings-form";
import { LeadsSection } from "@/components/campaigns/leads-section";
import { SequenceEditor } from "@/components/campaigns/sequence-editor";
import { CampaignStatusBadge } from "@/components/campaigns/status-badges";
import { LinkPending } from "@/components/link-pending";
import { PageRefresh } from "@/components/page-refresh";
import { SectionLoading } from "@/components/ui/page-loading";
import { nextWindowStart } from "@/lib/campaigns/time";
import { requireRole } from "@/lib/dal";
import type { CampaignRow } from "@/lib/database.types";
import { pageParam } from "@/lib/page-param";
import { findTemplate, loadTemplateList } from "@/lib/screens/templates";
import { isId } from "@/lib/validate";
import { requireActiveProject } from "@/lib/projects";
import { cn } from "@/lib/utils";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

const TABS = [
  { key: "pregled", label: "Pregled" },
  { key: "sekvenca", label: "Niz mejlova" },
  { key: "leadovi", label: "Leadovi" },
  { key: "podesavanja", label: "Podešavanja" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const query = await searchParams;
  const param = (key: string) => {
    const value = query[key];
    return typeof value === "string" ? value : undefined;
  };

  // Provera uloge i kampanja idu istim kruženjem do baze. Bez uloge requireRole
  // preusmerava, pa render ne stigne do dohvaćenog reda.
  const [me, campaign] = await Promise.all([
    requireRole("admin", "editor"),
    findCampaign(id),
  ]);
  const project = await requireActiveProject();

  if (!campaign || campaign.project_id !== project.id) notFound();

  const requested = param("tab");
  const tab: TabKey = TABS.some((t) => t.key === requested)
    ? (requested as TabKey)
    : campaign.status === "draft"
      ? "sekvenca"
      : "pregled";

  const nextStart = nextWindowStart(campaign);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
      <Link
        href="/kampanje"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        Sve kampanje
      </Link>

      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold break-words text-foreground">
              {campaign.name}
            </h1>
            <CampaignStatusBadge status={campaign.status} />
          </div>
          {campaign.status === "active" && nextStart && (
            <p className="mt-1 text-sm text-muted-foreground">
              {describeWindow(nextStart, campaign.timezone)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {/* Niz i podešavanja menja samo korisnik, pa se tamo ništa ne
              osvežava dok radi */}
          <PageRefresh auto={tab === "pregled" || tab === "leadovi"} />
          <CampaignActions id={campaign.id} status={campaign.status} />
        </div>
      </div>

      <nav className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b px-4">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/kampanje/${campaign.id}?tab=${t.key}`}
            className={cn(
              "-mb-px flex shrink-0 items-center border-b-2 px-3 py-2 text-sm transition-colors",
              t.key === tab
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            <LinkPending />
          </Link>
        ))}
      </nav>

      {/* Zaglavlje i kartice se vide odmah, a sadržaj kartice stiže za njima */}
      <Suspense key={tab} fallback={<SectionLoading />}>
        {tab === "pregled" && <OverviewTab campaign={campaign} />}
        {tab === "sekvenca" && (
          <SequenceTab
            campaign={campaign}
            templateId={Number(param("sablon"))}
            canEditTemplates={me.role === "admin"}
          />
        )}
        {tab === "leadovi" && (
          <LeadsTab
            campaign={campaign}
            status={param("status")}
            search={param("q") ?? ""}
            page={pageParam(query)}
          />
        )}
        {tab === "podesavanja" && <SettingsTab campaignId={campaign.id} />}
      </Suspense>
    </div>
  );
}

async function OverviewTab({ campaign }: { campaign: CampaignRow }) {
  return <CampaignOverview {...await loadCampaignOverview(campaign)} />;
}

async function SequenceTab({
  campaign,
  templateId,
  canEditTemplates,
}: {
  campaign: CampaignRow;
  // Šablon izabran na strani Mejl šabloni
  templateId: number;
  canEditTemplates: boolean;
}) {
  const [sequence, templates, incoming] = await Promise.all([
    loadCampaignSequence(campaign),
    loadTemplateList(campaign.project_id),
    isId(templateId) ? findTemplate(campaign.project_id, templateId) : null,
  ]);
  return (
    <SequenceEditor
      {...sequence}
      campaignName={campaign.name}
      templates={templates}
      incoming={incoming}
      canEditTemplates={canEditTemplates}
    />
  );
}

async function LeadsTab({
  campaign,
  status,
  search,
  page,
}: {
  campaign: CampaignRow;
  status: string | undefined;
  search: string;
  page: number;
}) {
  const data = await loadCampaignLeads(campaign, {
    status,
    search,
    page,
  }).catch((error: Error) => error);
  if (data instanceof Error) {
    return (
      <p className="text-sm text-red-500">
        Greška pri učitavanju leadova: {data.message}. Leadovi su sačuvani.
        Proveri da su pokrenute sve skripte iz foldera db/.
      </p>
    );
  }
  const { outOfRange, ...leads } = data;
  if (outOfRange) {
    const target = new URLSearchParams({ tab: "leadovi" });
    if (leads.statusFilter) target.set("status", leads.statusFilter);
    if (search) target.set("q", search);
    redirect(`/kampanje/${campaign.id}?${target}`);
  }
  return <LeadsSection {...leads} />;
}

async function SettingsTab({ campaignId }: { campaignId: number }) {
  const settings = await loadCampaignSettings(campaignId);
  if (!settings) notFound();
  return <CampaignSettingsForm {...settings} />;
}
