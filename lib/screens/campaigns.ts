import "server-only";

import { canReadInbox, effectiveDailyLimit } from "@/lib/campaigns/accounts";
import { LEAD_STATUSES } from "@/lib/campaigns/constants";
import { forecastCampaign } from "@/lib/campaigns/forecast";
import { leadSearchTerm } from "@/lib/campaigns/lead-search";
import { getContactCategories } from "@/lib/categories";
import { COMMUNICATION_STATUSES } from "@/lib/constants";
import type { CampaignRow, LeadStatus } from "@/lib/database.types";
import { restoreInlineImages } from "@/lib/email/stored-images";
import type { Project } from "@/lib/projects";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { isOneOf } from "@/lib/validate";

const LEADS_PAGE_SIZE = 50;

export async function loadCampaigns(project: Project) {
  const supabase = createClient();

  // Brojevi se računaju u bazi i stižu istim upitom, umesto po pet zasebnih za
  // svaku kampanju
  const { data: campaigns, error } = await supabase
    .from("campaigns")
    .select(
      "id, name, status, track_opens, created_at, started_at, leads:campaign_leads(count), replied:campaign_leads(count), bounced:campaign_leads(count), sent:emails(count), opened:emails(count)",
    )
    .eq("project_id", project.id)
    .not("replied.replied_at", "is", null)
    .eq("bounced.status", "bounced")
    .not("sent.campaign_step", "is", null)
    .eq("sent.status", "sent")
    .not("opened.opened_at", "is", null)
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);

  return (campaigns ?? []).map((campaign) => ({
    ...campaign,
    stats: {
      leads: campaign.leads[0]?.count ?? 0,
      replied: campaign.replied[0]?.count ?? 0,
      sent: campaign.sent[0]?.count ?? 0,
      opened: campaign.opened[0]?.count ?? 0,
      bounced: campaign.bounced[0]?.count ?? 0,
    },
  }));
}

// Spisak za izbor kampanje
export async function loadCampaignNames(project: Project) {
  const { data } = await createClient()
    .from("campaigns")
    .select("id, name, status")
    .eq("project_id", project.id)
    .order("created_at", { ascending: false });
  return data ?? [];
}

// Da li je kampanja sa aktivnog projekta proverava pozivalac
export async function findCampaign(id: number): Promise<CampaignRow | null> {
  const { data } = await createClient()
    .from("campaigns")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  return data;
}

// Kartica Pregled
export async function loadCampaignOverview(campaign: CampaignRow) {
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

  return {
    timeZone: campaign.timezone,
    trackOpens: campaign.track_opens,
    trackClicks: campaign.track_clicks,
    forecast,
    totalLeads,
    contactedLeads,
    repliedLeads,
    leadCounts: Object.fromEntries(leadCounts),
    emails: sent.map((e) => ({
      step: e.campaign_step ?? 0,
      variant: e.step_variant ?? 0,
      accountId: e.account_id,
      opened: !!e.opened_at,
      clicked: !!e.clicked_at,
      replied: !!e.replied_at,
      bounced: !!e.bounced_at,
      sentAt: e.sent_at,
    })),
    steps: (steps ?? []).map((s) => ({
      position: s.position,
      variants: s.variants.length,
    })),
    accountNames: Object.fromEntries(accountNames),
    replies: replies ?? [],
  };
}

// Editor dobija slike kao data: URL (u bazi su reference)
export async function loadCampaignSteps(campaignId: number) {
  const supabase = createClient();
  const { data: steps } = await supabase
    .from("campaign_steps")
    .select("position, delay_days, same_thread, variants")
    .eq("campaign_id", campaignId)
    .order("position");

  return Promise.all(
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
}

// Kartica Niz mejlova
export async function loadCampaignSequence({
  id: campaignId,
  text_only: textOnly,
}: CampaignRow) {
  const supabase = createClient();

  const [steps, { data: sample }, { data: customRows }, { data: accounts }] =
    await Promise.all([
      loadCampaignSteps(campaignId),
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

  return {
    campaignId,
    textOnly,
    initialSteps: steps.length
      ? steps
      : [
          {
            delayDays: 0,
            sameThread: false,
            variants: [{ subject: "", body: "" }],
          },
        ],
    customKeys: [...customKeys].sort(),
    sample: sample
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
      : null,
    accounts: (accounts ?? []).filter((a) => a.status !== "broken"),
  };
}

// Kartica Leadovi
export async function loadCampaignLeads(
  campaign: CampaignRow,
  {
    status,
    search,
    page,
  }: { status: string | undefined; search: string; page: number },
) {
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

  // Strana van opsega (stari link, uklonjeni leadovi)
  const outOfRange =
    page > 1 && (error?.code === "PGRST103" || leads?.length === 0);
  // Prazan spisak bi izgledao kao da su leadovi nestali
  if (error && !outOfRange) throw new Error(error.message);

  const counts: Partial<Record<LeadStatus, number>> = Object.fromEntries(
    statusCounts.filter(([, n]) => n > 0),
  );

  return {
    outOfRange,
    campaignId,
    leads: (leads ?? []).map((lead) => ({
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
    })),
    total: count ?? 0,
    counts,
    stepCount: stepCount ?? 0,
    page,
    pageSize: LEADS_PAGE_SIZE,
    statusFilter,
    search,
    categories: categories.map((c) => ({
      value: c.value,
      label: c.label,
    })),
    contactStatuses: [...COMMUNICATION_STATUSES],
    sendWindow: {
      timezone: campaign.timezone,
      send_days: campaign.send_days,
      window_start: campaign.window_start,
      window_end: campaign.window_end,
    },
  };
}

// Kartica Podešavanja
export async function loadCampaignSettings(campaignId: number) {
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

  if (!campaign) return null;

  return {
    campaign: {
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
    },
    accounts: (accounts ?? []).map((a) => ({
      id: a.id,
      email: a.email,
      provider: a.provider,
      status: a.status,
      dailyLimit: effectiveDailyLimit(a),
      canRead: canReadInbox(a),
    })),
    selectedAccountIds: (links ?? []).map((l) => l.account_id),
  };
}
