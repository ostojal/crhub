import { CampaignActions } from "@/components/campaigns/campaign-actions";
import { CampaignOverview } from "@/components/campaigns/campaign-overview";
import { CampaignSettingsForm } from "@/components/campaigns/campaign-settings-form";
import { LeadsSection } from "@/components/campaigns/leads-section";
import { SequenceEditor } from "@/components/campaigns/sequence-editor";
import { CampaignStatusBadge } from "@/components/campaigns/status-badges";
import { LinkPending } from "@/components/link-pending";
import { PageRefresh } from "@/components/page-refresh";
import { SectionLoading } from "@/components/ui/page-loading";
import { COMMUNICATION_STATUSES } from "@/lib/constants";
import { LEAD_STATUSES } from "@/lib/campaigns/constants";
import { canReadInbox, effectiveDailyLimit } from "@/lib/campaigns/accounts";
import { getContactCategories } from "@/lib/categories";
import { forecastCampaign } from "@/lib/campaigns/forecast";
import { leadSearchTerm } from "@/lib/campaigns/lead-search";
import { nextWindowStart } from "@/lib/campaigns/time";
import { requireRole } from "@/lib/dal";
import type { CampaignRow, LeadStatus } from "@/lib/database.types";
import { restoreInlineImages } from "@/lib/email/stored-images";
import { pageParam } from "@/lib/page-param";
import { requireActiveProject } from "@/lib/projects";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { isOneOf } from "@/lib/validate";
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

const LEADS_PAGE_SIZE = 50;

function describeWindow(nextStart: Date, timeZone: string): string {
  if (nextStart.getTime() <= Date.now()) {
    return "Slanje je u toku (prozor za slanje je otvoren).";
  }
  const when = nextStart.toLocaleString("sr-Latn-RS", {
    timeZone,
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `Sledeći prozor za slanje: ${when} (${timeZone}).`;
}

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
  const [, { data: campaign }] = await Promise.all([
    requireRole("admin", "editor"),
    createClient().from("campaigns").select("*").eq("id", id).maybeSingle(),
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
          <SequenceTab campaignId={campaign.id} textOnly={campaign.text_only} />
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
  const supabase = createClient();
  const campaignId = campaign.id;

  const [
    forecast,
    leads,
    emails,
    { data: steps },
    { data: replies },
    { data: accounts },
  ] = await Promise.all([
    forecastCampaign(supabase, campaign),
    fetchAll((from, to) =>
      supabase
        .from("campaign_leads")
        .select("status, replied_at, last_sent_at")
        .eq("campaign_id", campaignId)
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("emails")
        .select(
          "campaign_step, step_variant, account_id, opened_at, clicked_at, replied_at, bounced_at, sent_at",
        )
        .eq("campaign_id", campaignId)
        .eq("status", "sent")
        .not("campaign_step", "is", null)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("campaign_steps")
      .select("position, variants")
      .eq("campaign_id", campaignId)
      .order("position"),
    supabase
      .from("inbox_messages")
      .select("id, from_email, from_name, subject, snippet, kind, received_at")
      .eq("campaign_id", campaignId)
      .order("received_at", { ascending: false })
      .limit(8),
    supabase
      .from("campaign_accounts")
      .select("email_accounts(id, email)")
      .eq("campaign_id", campaignId),
  ]);

  const leadCounts = new Map<LeadStatus, number>();
  for (const lead of leads) {
    leadCounts.set(lead.status, (leadCounts.get(lead.status) ?? 0) + 1);
  }
  const totalLeads = leads.length;
  const repliedLeads = leads.filter((l) => l.replied_at).length;
  const contactedLeads = leads.filter((l) => l.last_sent_at).length;

  const sent = emails;
  const accountNames = new Map(
    (accounts ?? [])
      .map((a) => a.email_accounts)
      .filter((a): a is { id: number; email: string } => !!a)
      .map((a) => [a.id, a.email]),
  );

  return (
    <CampaignOverview
      timeZone={campaign.timezone}
      trackOpens={campaign.track_opens}
      trackClicks={campaign.track_clicks}
      forecast={forecast}
      totalLeads={totalLeads}
      contactedLeads={contactedLeads}
      repliedLeads={repliedLeads}
      leadCounts={Object.fromEntries(leadCounts)}
      emails={sent.map((e) => ({
        step: e.campaign_step ?? 0,
        variant: e.step_variant ?? 0,
        accountId: e.account_id,
        opened: !!e.opened_at,
        clicked: !!e.clicked_at,
        replied: !!e.replied_at,
        bounced: !!e.bounced_at,
        sentAt: e.sent_at,
      }))}
      steps={(steps ?? []).map((s) => ({
        position: s.position,
        variants: s.variants.length,
      }))}
      accountNames={Object.fromEntries(accountNames)}
      replies={replies ?? []}
    />
  );
}

async function SequenceTab({
  campaignId,
  textOnly,
}: {
  campaignId: number;
  textOnly: boolean;
}) {
  const supabase = createClient();

  const [
    { data: steps },
    { data: sample },
    { data: customRows },
    { data: accounts },
  ] = await Promise.all([
    supabase
      .from("campaign_steps")
      .select("position, delay_days, same_thread, variants")
      .eq("campaign_id", campaignId)
      .order("position"),
    supabase
      .from("campaign_leads")
      .select(
        "id, email, custom_fields, contacts(first_name, last_name, company, job_title, city, gender, vocative)",
      )
      .eq("campaign_id", campaignId)
      .order("id")
      .limit(1)
      .maybeSingle(),
    supabase
      .from("campaign_leads")
      .select("custom_fields")
      .eq("campaign_id", campaignId)
      .order("id")
      .limit(500),
    supabase
      .from("email_accounts")
      .select("id, email, from_name, signature, status")
      .order("email"),
  ]);

  const customKeys = new Set<string>();
  for (const row of customRows ?? []) {
    for (const key of Object.keys(row.custom_fields ?? {})) customKeys.add(key);
  }

  // Editor dobija slike kao data: URL (u bazi su reference)
  const restored = await Promise.all(
    (steps ?? []).map(async (step) => ({
      delayDays: step.delay_days,
      sameThread: step.same_thread,
      variants: await Promise.all(
        step.variants.map(async (v) => ({
          subject: v.subject,
          body: await restoreInlineImages(supabase, v.body),
        })),
      ),
    })),
  );

  return (
    <SequenceEditor
      campaignId={campaignId}
      textOnly={textOnly}
      initialSteps={
        restored.length
          ? restored
          : [
              {
                delayDays: 0,
                sameThread: false,
                variants: [{ subject: "", body: "" }],
              },
            ]
      }
      customKeys={[...customKeys].sort()}
      sample={
        sample
          ? {
              email: sample.email,
              contact: sample.contacts ?? {
                first_name: null,
                last_name: null,
                company: null,
                job_title: null,
                city: null,
              },
              custom: sample.custom_fields ?? {},
              seedId: sample.id,
            }
          : null
      }
      accounts={(accounts ?? []).filter((a) => a.status !== "broken")}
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
  const campaignId = campaign.id;
  const supabase = createClient();
  const statusFilter =
    status && isOneOf(status, LEAD_STATUSES) ? (status as LeadStatus) : null;

  let query = supabase
    .from("campaign_leads")
    .select(
      "id, email, status, next_step, next_send_at, last_sent_at, replied_at, last_error, contact_id, send_from, send_until, send_any_day, contacts(first_name, last_name, company, gender, vocative), email_accounts(email)",
      { count: "exact" },
    )
    .eq("campaign_id", campaignId)
    .order("id", { ascending: true })
    .range((page - 1) * LEADS_PAGE_SIZE, page * LEADS_PAGE_SIZE - 1);

  if (statusFilter) query = query.eq("status", statusFilter);
  const term = leadSearchTerm(search);
  if (term) query = query.ilike("email", `%${term}%`);

  const [
    { data: leads, count, error },
    statusCounts,
    { count: stepCount },
    categories,
  ] = await Promise.all([
    query,
    Promise.all(
      LEAD_STATUSES.map(async (s) => {
        const { count: n } = await supabase
          .from("campaign_leads")
          .select("id", { count: "exact", head: true })
          .eq("campaign_id", campaignId)
          .eq("status", s);
        return [s, n ?? 0] as const;
      }),
    ),
    supabase
      .from("campaign_steps")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campaignId),
    getContactCategories(),
  ]);

  // Strana van opsega (stari link, uklonjeni leadovi) → prva
  if (page > 1 && (error?.code === "PGRST103" || leads?.length === 0)) {
    const target = new URLSearchParams({ tab: "leadovi" });
    if (statusFilter) target.set("status", statusFilter);
    if (search) target.set("q", search);
    redirect(`/kampanje/${campaignId}?${target}`);
  }

  const counts: Partial<Record<LeadStatus, number>> = Object.fromEntries(
    statusCounts.filter(([, n]) => n > 0),
  );

  return (
    <LeadsSection
      campaignId={campaignId}
      leads={(leads ?? []).map((lead) => ({
        id: lead.id,
        email: lead.email,
        status: lead.status,
        nextStep: lead.next_step,
        nextSendAt: lead.next_send_at,
        lastSentAt: lead.last_sent_at,
        repliedAt: lead.replied_at,
        lastError: lead.last_error,
        contactId: lead.contact_id,
        name:
          [lead.contacts?.first_name, lead.contacts?.last_name]
            .filter(Boolean)
            .join(" ") || null,
        company: lead.contacts?.company ?? null,
        account: lead.email_accounts?.email ?? null,
        firstName: lead.contacts?.first_name ?? null,
        gender: lead.contacts?.gender ?? null,
        vocative: lead.contacts?.vocative ?? null,
        send_from: lead.send_from,
        send_until: lead.send_until,
        send_any_day: lead.send_any_day,
      }))}
      total={count ?? 0}
      counts={counts}
      stepCount={stepCount ?? 0}
      page={page}
      pageSize={LEADS_PAGE_SIZE}
      statusFilter={statusFilter}
      search={search}
      categories={categories.map((c) => ({
        value: c.value,
        label: c.label,
      }))}
      contactStatuses={[...COMMUNICATION_STATUSES]}
      sendWindow={{
        timezone: campaign.timezone,
        send_days: campaign.send_days,
        window_start: campaign.window_start,
        window_end: campaign.window_end,
      }}
    />
  );
}

async function SettingsTab({ campaignId }: { campaignId: number }) {
  const supabase = createClient();

  const [{ data: campaign }, { data: accounts }, { data: links }] =
    await Promise.all([
      supabase.from("campaigns").select("*").eq("id", campaignId).single(),
      supabase.from("email_accounts").select("*").order("email"),
      supabase
        .from("campaign_accounts")
        .select("account_id")
        .eq("campaign_id", campaignId),
    ]);

  if (!campaign) notFound();

  return (
    <CampaignSettingsForm
      campaign={{
        id: campaign.id,
        name: campaign.name,
        timezone: campaign.timezone,
        sendDays: campaign.send_days,
        windowStart: campaign.window_start,
        windowEnd: campaign.window_end,
        dailyLimit: campaign.daily_limit,
        newLeadsDailyLimit: campaign.new_leads_daily_limit,
        stopOnReply: campaign.stop_on_reply,
        stopOnAutoReply: campaign.stop_on_auto_reply,
        trackOpens: campaign.track_opens,
        trackClicks: campaign.track_clicks,
        unsubscribeLink: campaign.unsubscribe_link,
        textOnly: campaign.text_only,
      }}
      accounts={(accounts ?? []).map((a) => ({
        id: a.id,
        email: a.email,
        provider: a.provider,
        status: a.status,
        dailyLimit: effectiveDailyLimit(a),
        canRead: canReadInbox(a),
      }))}
      selectedAccountIds={(links ?? []).map((l) => l.account_id)}
    />
  );
}
