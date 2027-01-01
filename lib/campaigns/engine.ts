import "server-only";

import { setContactStatus } from "@/lib/contact-status";
import type {
  CampaignLeadRow,
  CampaignRow,
  CampaignStepRow,
  CommunicationStatus,
  Database,
  EmailAccountRow,
  LeadStatus,
} from "@/lib/database.types";
import { extractInlineImages, htmlToText } from "@/lib/email/html";
import type { PlaceholderContact } from "@/lib/email/placeholders";
import { replySubject } from "@/lib/email/reply";
import { advanceStatusForEmail, markContactFailed } from "@/lib/email/status";
import { restoreInlineImages } from "@/lib/email/stored-images";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  effectiveDailyLimit,
  markAccountBroken,
  pauseAccount,
  sendFromAccount,
} from "./accounts";
import { addToBlocklist, loadBlocklist, type Blocklist } from "./blocklist";
import {
  renderCampaignText,
  spintaxSeed,
  UNSUBSCRIBE_PLACEHOLDER,
  unresolvedPlaceholders,
} from "./render";
import { CLOSED_CONTACT_STATUSES, maxIntervalOf } from "./constants";
import { hasTerm, isOffDay, NO_TERM } from "./lead-term";
import { isInSendHours, startOfZonedDay, zonedIsoDay } from "./time";
import {
  newTrackingToken,
  openPixelHtml,
  rewriteLinks,
  unsubscribeUrl,
} from "./tracking";

type Client = SupabaseClient<Database>;

// Dnevni limit naloga se broji po beogradskom kalendarskom danu
export const ACCOUNT_LIMIT_TZ = "Europe/Belgrade";

// Lead koji je preuzet za slanje se zaključava ovoliko — ako proces pukne,
// lead se posle toga ponovo nudi
const LEAD_LOCK_MINUTES = 15;
const RETRY_BASE_MINUTES = 30;
const MAX_ATTEMPTS = 3;
// Najviše leadova po kampanji u jednom cron pozivu
const LEADS_PER_CAMPAIGN = 40;
const MAX_ERROR_LENGTH = 500;

export type CampaignTickResult = {
  campaigns: number;
  sent: number;
  failed: number;
  completed: number;
  error?: string;
};

type AccountState = {
  account: EmailAccountRow;
  sentToday: number;
  limit: number;
  // Rezervisan u ovom pozivu ili čeka razmak između mejlova
  busy: boolean;
};

type LeadWithContact = CampaignLeadRow & {
  contacts:
    | (PlaceholderContact & { email: string | null; deleted_at: string | null })
    | null;
};

const LEAD_SELECT =
  "*, contacts(first_name, last_name, company, job_title, city, email, gender, vocative, deleted_at)";

function minutesFromNow(minutes: number, from = new Date()): string {
  return new Date(from.getTime() + minutes * 60_000).toISOString();
}

function daysFromNow(days: number, from = new Date()): string {
  return new Date(from.getTime() + days * 86_400_000).toISOString();
}

export async function processCampaigns(
  deadline: number,
): Promise<CampaignTickResult> {
  const supabase = createClient();
  const now = new Date();

  const { data: campaigns, error } = await supabase
    .from("campaigns")
    .select("*, projects(archived)")
    .eq("status", "active");

  if (error) {
    return {
      campaigns: 0,
      sent: 0,
      failed: 0,
      completed: 0,
      error: error.message,
    };
  }

  const result: CampaignTickResult = {
    campaigns: 0,
    sent: 0,
    failed: 0,
    completed: 0,
  };

  // Nasumičan redosled: kad krug ne stigne sve, ne čeka uvek ista kampanja
  const open = await Promise.all(
    (campaigns ?? []).map(
      async (c) =>
        !c.projects?.archived &&
        isInSendHours(c, now) &&
        // Na dan kada kampanja ne šalje radi se samo ako neki lead ima termin
        // baš za danas
        (!isOffDay(c, now) || (await hasPlannedToday(supabase, c, now))),
    ),
  );
  const running = (campaigns ?? [])
    .filter((_, index) => open[index])
    .sort(() => Math.random() - 0.5);
  if (running.length === 0) return result;

  const blocklist = await loadBlocklist(supabase);
  // Stanje naloga se deli između kampanja: isti nalog može da šalje za više
  // kampanja, a dnevni limit je jedan
  const accounts = new Map<number, AccountState>();

  for (const campaign of running) {
    if (Date.now() > deadline) break;
    result.campaigns += 1;

    // Greška u jednoj kampanji ne sme da zaustavi ostale ni čitanje odgovora
    try {
      const outcome = await processCampaign(
        supabase,
        campaign,
        accounts,
        blocklist,
        deadline,
      );
      result.sent += outcome.sent;
      result.failed += outcome.failed;
      if (outcome.completed) result.completed += 1;
    } catch (error) {
      console.error(`[campaigns] Kampanja ${campaign.id}:`, error);
      result.error = `Kampanja ${campaign.id}: ${
        error instanceof Error ? error.message : "neočekivana greška"
      }`;
    }
  }

  return result;
}

// Leadovi čiji termin (lib/campaigns/lead-term.ts) obuhvata današnji dan i
// kojima je vreme. Na dan kada kampanja ne šalje idu samo oni kojima to ne
// smeta.
function plannedLeads<S extends string>(
  supabase: Client,
  campaign: CampaignRow,
  now: Date,
  select: S,
) {
  const today = zonedIsoDay(now, campaign.timezone);
  const query = supabase
    .from("campaign_leads")
    .select(select)
    .eq("campaign_id", campaign.id)
    .eq("status", "active")
    .lte("next_send_at", now.toISOString())
    .lte("send_from", today)
    .gte("send_until", today);
  return isOffDay(campaign, now) ? query.eq("send_any_day", true) : query;
}

async function hasPlannedToday(
  supabase: Client,
  campaign: CampaignRow,
  now: Date,
): Promise<boolean> {
  const { data } = await plannedLeads(supabase, campaign, now, "id").limit(1);
  return !!data?.length;
}

async function loadAccountStates(
  supabase: Client,
  accountIds: number[],
  states: Map<number, AccountState>,
): Promise<void> {
  const missing = accountIds.filter((id) => !states.has(id));
  if (missing.length === 0) return;

  const dayStart = startOfZonedDay(new Date(), ACCOUNT_LIMIT_TZ).toISOString();

  const [{ data: rows }, sent] = await Promise.all([
    supabase.from("email_accounts").select("*").in("id", missing),
    fetchAll((from, to) =>
      supabase
        .from("emails")
        .select("account_id")
        .in("account_id", missing)
        .in("status", ["sent", "sending"])
        .gte("created_at", dayStart)
        .order("id")
        .range(from, to),
    ),
  ]);

  const counts = new Map<number, number>();
  for (const row of sent) {
    if (row.account_id !== null) {
      counts.set(row.account_id, (counts.get(row.account_id) ?? 0) + 1);
    }
  }

  const now = Date.now();
  for (const account of rows ?? []) {
    states.set(account.id, {
      account,
      sentToday: counts.get(account.id) ?? 0,
      limit: effectiveDailyLimit(account),
      busy:
        account.status !== "active" ||
        new Date(account.next_available_at).getTime() > now,
    });
  }
}

function isUsable(state: AccountState | undefined): state is AccountState {
  return (
    !!state &&
    state.account.status === "active" &&
    !state.busy &&
    state.sentToday < state.limit
  );
}

// Nalog sa najviše preostalog dnevnog kapaciteta (ravnomerna rotacija)
function pickAccount(candidates: AccountState[]): AccountState | null {
  let best: AccountState | null = null;
  let bestLoad = Infinity;
  for (const state of candidates) {
    if (!isUsable(state)) continue;
    const load = state.sentToday / state.limit + Math.random() * 0.01;
    if (load < bestLoad) {
      best = state;
      bestLoad = load;
    }
  }
  return best;
}

// Atomska rezervacija: samo jedan cron poziv dobija nalog, i to tek kad
// prođe razmak od prethodnog mejla
async function reserveAccount(
  supabase: Client,
  state: AccountState,
): Promise<boolean> {
  const now = new Date();
  // Nasumičan razmak u podešenom opsegu ("od 3 do 8 minuta"), da slanje ne
  // ide u pravilnim intervalima kao kod mašine
  const min = state.account.min_interval_minutes;
  const max = maxIntervalOf(state.account);
  const next = minutesFromNow(min + Math.random() * (max - min), now);

  const { data } = await supabase
    .from("email_accounts")
    .update({ next_available_at: next, last_sent_at: now.toISOString() })
    .eq("id", state.account.id)
    .eq("status", "active")
    .lte("next_available_at", now.toISOString())
    .select("id")
    .maybeSingle();

  state.busy = true;
  return !!data;
}

async function releaseAccount(supabase: Client, state: AccountState) {
  await supabase
    .from("email_accounts")
    .update({ next_available_at: new Date().toISOString() })
    .eq("id", state.account.id);
  state.busy = false;
}

async function claimLead(
  supabase: Client,
  lead: CampaignLeadRow,
): Promise<boolean> {
  const { data } = await supabase
    .from("campaign_leads")
    .update({ next_send_at: minutesFromNow(LEAD_LOCK_MINUTES) })
    .eq("id", lead.id)
    .eq("status", "active")
    .eq("next_step", lead.next_step)
    .eq("next_send_at", lead.next_send_at)
    .select("id")
    .maybeSingle();

  return !!data;
}

async function setLead(
  supabase: Client,
  leadId: number,
  patch: Database["public"]["Tables"]["campaign_leads"]["Update"],
) {
  await supabase.from("campaign_leads").update(patch).eq("id", leadId);
}

type CampaignOutcome = { sent: number; failed: number; completed: boolean };

async function processCampaign(
  supabase: Client,
  campaign: CampaignRow,
  accounts: Map<number, AccountState>,
  blocklist: Blocklist,
  deadline: number,
): Promise<CampaignOutcome> {
  const outcome: CampaignOutcome = { sent: 0, failed: 0, completed: false };
  const now = new Date();

  const [{ data: steps }, { data: links }] = await Promise.all([
    supabase
      .from("campaign_steps")
      .select("*")
      .eq("campaign_id", campaign.id)
      .order("position", { ascending: true }),
    supabase
      .from("campaign_accounts")
      .select("account_id")
      .eq("campaign_id", campaign.id),
  ]);

  const accountIds = (links ?? []).map((l) => l.account_id);
  if (!steps?.length || accountIds.length === 0) return outcome;

  await loadAccountStates(supabase, accountIds, accounts);
  const pool = accountIds
    .map((id) => accounts.get(id))
    .filter((s): s is AccountState => !!s);

  // Dnevni limit kampanje se broji u njenoj vremenskoj zoni
  const dayStart = startOfZonedDay(now, campaign.timezone).toISOString();
  const today = await fetchAll((from, to) =>
    supabase
      .from("emails")
      .select("campaign_step")
      .eq("campaign_id", campaign.id)
      .in("status", ["sent", "sending"])
      .gte("created_at", dayStart)
      .order("id")
      .range(from, to),
  );

  let remaining = campaign.daily_limit - today.length;
  let newRemaining =
    campaign.new_leads_daily_limit === null
      ? Infinity
      : campaign.new_leads_daily_limit -
        today.filter((e) => e.campaign_step === 1).length;

  if (remaining > 0 && pool.some(isUsable)) {
    // Leadovi sa terminom za danas idu prvi, pa oni kojima termin pre ističe.
    // Limit novih leadova ih ne zaustavlja (ručno su izabrani za ovaj dan),
    // ali se u njega broje; dnevni limiti kampanje i naloga važe i za njih.
    //
    // Ostali: follow up-ovi imaju prednost, inače bi velika lista novih leadova
    // danima odlagala nastavke već započetih nizova. Čitaju se odvojeno od
    // novih leadova: follow up-ovi čiji je nalog na dnevnom limitu ne smeju
    // da zauzmu ceo red i zaustave nove leadove na slobodnim nalozima.
    const batch = Math.min(remaining, LEADS_PER_CAMPAIGN);
    const localDay = zonedIsoDay(now, campaign.timezone);
    const offDay = isOffDay(campaign, now);
    const dueQuery = () =>
      supabase
        .from("campaign_leads")
        .select(LEAD_SELECT)
        .eq("campaign_id", campaign.id)
        .eq("status", "active")
        .lte("next_send_at", now.toISOString())
        // Termin koji traje ili tek dolazi vodi upit iznad; istekao se ne
        // računa, pa lead ide po rasporedu
        .or(`send_from.is.null,send_until.lt.${localDay}`);
    const [{ data: planned }, { data: followUps }, { data: fresh }] =
      await Promise.all([
        plannedLeads(supabase, campaign, now, LEAD_SELECT)
          .order("send_until", { ascending: true })
          .order("next_send_at", { ascending: true })
          .order("id", { ascending: true })
          .limit(batch),
        offDay
          ? Promise.resolve({ data: [] })
          : dueQuery()
              .gt("next_step", 1)
              .order("next_send_at", { ascending: true })
              .limit(batch),
        newRemaining > 0 && !offDay
          ? dueQuery()
              .eq("next_step", 1)
              .order("next_send_at", { ascending: true })
              .order("id", { ascending: true })
              .limit(batch)
          : Promise.resolve({ data: [] }),
      ]);

    const leads = [
      ...(planned ?? []),
      ...(followUps ?? []),
      ...(fresh ?? []),
    ] as unknown as LeadWithContact[];
    const closed = await closedContacts(
      supabase,
      campaign.project_id,
      leads.map((l) => l.contact_id),
      campaign.stop_on_reply,
    );

    for (const lead of leads) {
      if (Date.now() > deadline || remaining <= 0) break;
      if (!pool.some(isUsable)) break;

      const step = steps.find((s) => s.position === lead.next_step);
      if (!step) {
        await setLead(supabase, lead.id, { status: "completed" });
        continue;
      }

      if (lead.contacts?.deleted_at) {
        await setLead(supabase, lead.id, {
          status: "paused",
          last_error: "Kontakt je u korpi.",
        });
        continue;
      }

      const contactStatus = closed.get(lead.contact_id);
      if (contactStatus) {
        await setLead(supabase, lead.id, {
          status: contactStatus === "Dobijen odgovor" ? "replied" : "completed",
          last_error: `Status kontakta u CRM-u: ${contactStatus}`,
        });
        continue;
      }

      if (blocklist.has(lead.email)) {
        await setLead(supabase, lead.id, {
          status: "unsubscribed",
          last_error: "Adresa je na listi blokiranih.",
        });
        continue;
      }

      if (
        step.position === 1 &&
        newRemaining <= 0 &&
        !hasTerm(lead, localDay)
      ) {
        continue;
      }

      // Follow up ide sa istog naloga kao prvi mejl (ista nit, isti
      // pošiljalac). Ako taj nalog više nije u kampanji ili je ugašen, preuzima
      // ga drugi nalog.
      const sticky = lead.account_id
        ? accounts.get(lead.account_id)
        : undefined;
      const stickyInPool =
        !!sticky &&
        accountIds.includes(sticky.account.id) &&
        sticky.account.status === "active";

      const state = stickyInPool
        ? isUsable(sticky)
          ? sticky
          : null
        : pickAccount(pool);
      if (!state) continue;

      if (!(await claimLead(supabase, lead))) continue;
      if (!(await reserveAccount(supabase, state))) {
        await setLead(supabase, lead.id, { next_send_at: lead.next_send_at });
        continue;
      }

      const sent = await sendStep(supabase, campaign, steps, step, lead, state);
      if (sent === "sent") {
        outcome.sent += 1;
        remaining -= 1;
        state.sentToday += 1;
        if (step.position === 1) newRemaining -= 1;
      } else if (sent === "failed") {
        outcome.failed += 1;
      } else {
        await releaseAccount(supabase, state);
      }
    }
  }

  // Kampanja je završena kad nijedan lead više nije u toku
  const { count: open } = await supabase
    .from("campaign_leads")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaign.id)
    .in("status", ["active", "paused"]);
  const { count: total } = await supabase
    .from("campaign_leads")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaign.id);

  if ((total ?? 0) > 0 && (open ?? 0) === 0) {
    await supabase
      .from("campaigns")
      .update({ status: "completed", updated_at: new Date().toISOString() })
      .eq("id", campaign.id)
      .eq("status", "active");
    outcome.completed = true;
  }

  return outcome;
}

async function closedContacts(
  supabase: Client,
  projectId: number,
  contactIds: number[],
  stopOnReply: boolean,
): Promise<Map<number, CommunicationStatus>> {
  const closed = new Map<number, CommunicationStatus>();
  if (contactIds.length === 0) return closed;

  const { data } = await supabase
    .from("contact_status")
    .select("contact_id, communication_status, updated_at")
    .eq("project_id", projectId)
    .in("contact_id", [...new Set(contactIds)])
    .order("updated_at", { ascending: false });

  const seen = new Set<number>();
  for (const row of data ?? []) {
    if (row.contact_id === null || seen.has(row.contact_id)) continue;
    seen.add(row.contact_id);
    // "Zaustavi kad odgovori" je isključeno: sam odgovor ne prekida niz, a
    // ishod koji je tim upisao ("Odbijeno", "Prihvaćeno"…) i dalje prekida
    if (!stopOnReply && row.communication_status === "Dobijen odgovor") {
      continue;
    }
    if (
      row.communication_status &&
      CLOSED_CONTACT_STATUSES.has(row.communication_status)
    ) {
      closed.set(row.contact_id, row.communication_status);
    }
  }
  return closed;
}

type PreviousEmail = {
  id: number;
  subject: string;
  message_id: string | null;
  gmail_thread_id: string | null;
  account_id: number | null;
};

function unsubscribeFooter(url: string): string {
  return `<p style="margin-top:24px;font-size:12px;color:#888888">Ako ne želite da primate ove poruke, <a href="${url}" style="color:#888888">odjavite se ovde</a>.</p>`;
}

type StepResult = "sent" | "failed" | "skipped";

async function sendStep(
  supabase: Client,
  campaign: CampaignRow,
  steps: CampaignStepRow[],
  step: CampaignStepRow,
  lead: LeadWithContact,
  state: AccountState,
): Promise<StepResult> {
  const account = state.account;
  const variants = step.variants.filter((v) => v.body?.trim());
  if (variants.length === 0) {
    await setLead(supabase, lead.id, {
      status: "error",
      last_error: `Korak ${step.position} nema tekst.`,
    });
    return "skipped";
  }

  const variantIndex = lead.id % variants.length;
  const variant = variants[variantIndex];

  const contact: PlaceholderContact = lead.contacts ?? {
    first_name: null,
    last_name: null,
    company: null,
    job_title: null,
    city: null,
  };
  const render = (text: string, html: boolean) =>
    renderCampaignText(text, {
      contact,
      sender: { full_name: account.from_name, email: account.email },
      custom: lead.custom_fields ?? {},
      seed: spintaxSeed(lead.id, step.position),
      html,
    });

  // Prethodni mejlovi istom leadu u ovom krugu — za nastavak niti. Posle
  // "Kreni ispočetka" niz počinje novom niti.
  const { data: previousRows } = await supabase
    .from("emails")
    .select("id, subject, message_id, gmail_thread_id, account_id")
    .eq("campaign_lead_id", lead.id)
    .eq("campaign_round", lead.round)
    .eq("status", "sent")
    .order("campaign_step", { ascending: true });
  const previous = (previousRows ?? []) as PreviousEmail[];
  const first = previous[0];
  const last = previous[previous.length - 1];

  const threaded = step.position > 1 && step.same_thread && !!first;
  const subject = threaded
    ? replySubject(first.subject)
    : render(variant.subject || first?.subject || "", false);

  let body = render(variant.body, true);
  if (account.signature?.trim()) {
    body = `${body}<br><br>${account.signature}`;
  }

  const missing = [
    ...unresolvedPlaceholders(subject),
    ...unresolvedPlaceholders(body),
  ];
  if (missing.length > 0 || !subject.trim()) {
    await setLead(supabase, lead.id, {
      status: "error",
      next_send_at: lead.next_send_at,
      last_error: missing.length
        ? `Nepoznat placeholder: ${missing.map((m) => `{{${m}}}`).join(", ")}`
        : "Mejl nema naslov.",
    });
    return "skipped";
  }

  const token = newTrackingToken();
  const unsubscribe = unsubscribeUrl(token);
  const unsubscribeLink = `<a href="${unsubscribe}">odjavite se</a>`;
  const placeholderPattern = new RegExp(
    `\\{\\{\\s*${UNSUBSCRIBE_PLACEHOLDER}\\s*\\}\\}`,
    "gi",
  );
  const hasPlaceholder = placeholderPattern.test(body);
  placeholderPattern.lastIndex = 0;

  // Verzija koja se čuva u bazi i prikazuje u aplikaciji — bez piksela za
  // praćenje i preusmerenih linkova, da pregled u aplikaciji ne bi brojao
  // otvaranja
  const withUnsubscribe = (html: string) =>
    hasPlaceholder
      ? html.replace(placeholderPattern, unsubscribeLink)
      : campaign.unsubscribe_link
        ? `${html}${unsubscribeFooter(unsubscribe)}`
        : html;

  const storedBody = withUnsubscribe(body);

  // "Samo tekst": mejl izgleda kao otkucan u običnom klijentu — bez HTML-a,
  // slika i praćenja (piksel i preusmereni linkovi traže HTML)
  const textOnly = campaign.text_only;
  let sendBody =
    !textOnly && campaign.track_clicks ? rewriteLinks(body, token) : body;
  sendBody = withUnsubscribe(sendBody);
  if (!textOnly && campaign.track_opens) {
    sendBody = `${sendBody}${openPixelHtml(token)}`;
  }

  const userId = campaign.created_by ?? account.created_by;
  if (!userId) {
    await setLead(supabase, lead.id, {
      next_send_at: lead.next_send_at,
      last_error: "Kampanja nema vlasnika.",
    });
    return "skipped";
  }

  const { data: email, error: insertError } = await supabase
    .from("emails")
    .insert({
      project_id: campaign.project_id,
      contact_id: lead.contact_id,
      user_id: userId,
      to_email: lead.email,
      subject,
      body: storedBody,
      status: "sending",
      claimed_at: new Date().toISOString(),
      scheduled_at: new Date().toISOString(),
      campaign_id: campaign.id,
      campaign_lead_id: lead.id,
      campaign_step: step.position,
      campaign_round: lead.round,
      step_variant: variantIndex,
      account_id: account.id,
      tracking_token: token,
      reply_to_email_id: threaded ? (last?.id ?? null) : null,
    })
    .select()
    .single();

  if (insertError || !email) {
    // 23505: ovaj korak je ovom leadu već poslat (ili se upravo šalje)
    if (insertError?.code === "23505") {
      await advanceLead(supabase, steps, step, lead, account.id, new Date());
    } else {
      await setLead(supabase, lead.id, { next_send_at: lead.next_send_at });
    }
    return "skipped";
  }

  const html = await restoreInlineImages(supabase, sendBody);
  const { html: mimeHtml, images } = extractInlineImages(html);

  const references = previous
    .map((p) => p.message_id)
    .filter((id): id is string => !!id);

  const extraHeaders: [string, string][] = [];
  if (campaign.unsubscribe_link || hasPlaceholder) {
    extraHeaders.push(["List-Unsubscribe", `<${unsubscribe}>`]);
    extraHeaders.push(["List-Unsubscribe-Post", "List-Unsubscribe=One-Click"]);
  }

  const result = await sendFromAccount(account, {
    to: lead.email,
    cc: [],
    bcc: [],
    subject,
    bodyText: htmlToText(mimeHtml),
    bodyHtml: textOnly ? null : mimeHtml,
    inlineImages: textOnly ? [] : images,
    inReplyTo: threaded ? (last?.message_id ?? null) : null,
    references: threaded && references.length ? references.join(" ") : null,
    gmailThreadId:
      threaded && last?.account_id === account.id
        ? (last.gmail_thread_id ?? null)
        : null,
    extraHeaders,
  });

  const sentAt = new Date();

  if (result.ok) {
    await supabase
      .from("emails")
      .update({
        status: "sent",
        sent_at: sentAt.toISOString(),
        message_id: result.messageId,
        gmail_message_id: result.providerMessageId ?? null,
        gmail_thread_id: result.threadId,
        error: null,
      })
      .eq("id", email.id);

    await advanceLead(supabase, steps, step, lead, account.id, sentAt);
    await logToCrm(
      supabase,
      campaign,
      email.id,
      lead,
      subject,
      userId,
      account,
    );
    await supabase
      .from("email_accounts")
      .update({
        last_error: null,
        rate_limit_hits: 0,
        rate_limited_until: null,
      })
      .eq("id", account.id)
      .or("last_error.not.is.null,rate_limit_hits.gt.0");

    return "sent";
  }

  if (
    result.kind === "rate" ||
    (result.kind === "temporary" && result.outage)
  ) {
    // Mejl nije otišao i nije kriv ni lead ni primalac: red se uklanja, lead
    // ne gubi pokušaj i nastavlja čim nalogu prođe pauza
    await supabase.from("emails").delete().eq("id", email.id);
    const until = await pauseAccount(
      supabase,
      account,
      result.kind === "rate" ? "rate" : "outage",
      result.error,
      result.retryAt,
    );
    await setLead(supabase, lead.id, {
      next_send_at: step.position > 1 ? until : lead.next_send_at,
    });
    return "failed";
  }

  await supabase
    .from("emails")
    .update({
      status: "failed",
      error: result.error.slice(0, MAX_ERROR_LENGTH),
    })
    .eq("id", email.id);

  if (result.kind === "unknown") {
    await setLead(supabase, lead.id, {
      status: "error",
      last_error: result.error.slice(0, MAX_ERROR_LENGTH),
    });
    await markContactFailed(
      supabase,
      campaign.project_id,
      lead.contact_id,
      account.email,
    );
    return "failed";
  }

  if (result.kind === "auth") {
    await markAccountBroken(supabase, account.id, result.error);
    state.account = { ...account, status: "broken" };
    // Lead ostaje u redu — preuzeće ga drugi nalog ili ovaj kad se popravi
    await setLead(supabase, lead.id, {
      next_send_at: new Date().toISOString(),
      last_error: result.error.slice(0, MAX_ERROR_LENGTH),
    });
    return "failed";
  }

  if (result.kind === "recipient") {
    await supabase
      .from("emails")
      .update({ bounced_at: sentAt.toISOString() })
      .eq("id", email.id);
    await setLead(supabase, lead.id, {
      status: "bounced",
      last_error: result.error.slice(0, MAX_ERROR_LENGTH),
    });
    await addToBlocklist(supabase, lead.email, "bounce");
    await markContactFailed(
      supabase,
      campaign.project_id,
      lead.contact_id,
      account.email,
    );
    return "failed";
  }

  const attempts = lead.attempts + 1;
  const status: LeadStatus = attempts >= MAX_ATTEMPTS ? "error" : "active";
  await setLead(supabase, lead.id, {
    status,
    attempts,
    next_send_at: minutesFromNow(RETRY_BASE_MINUTES * attempts),
    last_error: result.error.slice(0, MAX_ERROR_LENGTH),
  });
  if (status === "error") {
    await markContactFailed(
      supabase,
      campaign.project_id,
      lead.contact_id,
      account.email,
    );
  }
  if (result.kind === "other") {
    await supabase
      .from("email_accounts")
      .update({ last_error: result.error.slice(0, MAX_ERROR_LENGTH) })
      .eq("id", account.id);
  }
  return "failed";
}

async function advanceLead(
  supabase: Client,
  steps: CampaignStepRow[],
  step: CampaignStepRow,
  lead: CampaignLeadRow,
  accountId: number,
  sentAt: Date,
) {
  const next = steps.find((s) => s.position > step.position);

  await setLead(supabase, lead.id, {
    next_step: next ? next.position : step.position + 1,
    next_send_at: next
      ? daysFromNow(next.delay_days, sentAt)
      : sentAt.toISOString(),
    status: next ? "active" : "completed",
    // Nalog koji je stvarno poslao — sledeći follow up ide sa njega, u istu
    // nit (i kad je preuzeo lead od pokvarenog ili uklonjenog naloga)
    account_id: accountId,
    last_sent_at: sentAt.toISOString(),
    attempts: 0,
    last_error: null,
    // Termin je važio za ovaj mejl
    ...NO_TERM,
  });
}

// Mejl iz kampanje se u CRM-u vidi isto kao mejl iz kompozera: interakcija
// u istoriji kontakta i status koji ide naviše ("Poslato" → "Poslat follow
// up"). Greške ovde ne obaraju slanje — mejl je već otišao.
async function logToCrm(
  supabase: Client,
  campaign: CampaignRow,
  emailId: number,
  lead: CampaignLeadRow,
  subject: string,
  userId: number,
  account: EmailAccountRow,
) {
  try {
    await supabase.from("interactions").insert({
      project_id: campaign.project_id,
      contact_id: lead.contact_id,
      user_id: userId,
      type: "email",
      notes: `Poslat mejl: „${subject}” (kampanja „${campaign.name}”, sa ${account.email})`,
    });
    await advanceStatusForEmail(
      supabase,
      campaign.project_id,
      lead.contact_id,
      emailId,
      account.email,
    );
  } catch (error) {
    console.error("[campaigns] Upis u CRM nije uspeo:", error);
  }
}

// Kad stigne odgovor: lead staje, kontakt dobija "Dobijen odgovor" (osim ako
// je već u boljem ishodu)
export async function markContactReplied(
  supabase: Client,
  projectId: number,
  contactId: number,
  actor: string,
): Promise<void> {
  const { data } = await supabase
    .from("contact_status")
    .select("communication_status")
    .eq("project_id", projectId)
    .eq("contact_id", contactId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const status = data?.communication_status ?? null;
  if (status !== null && CLOSED_CONTACT_STATUSES.has(status)) return;

  await setContactStatus(
    supabase,
    projectId,
    contactId,
    { communication_status: "Dobijen odgovor" },
    actor,
  );
}
