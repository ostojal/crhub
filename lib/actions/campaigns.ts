"use server";

import { sendFromAccount } from "@/lib/campaigns/accounts";
import { loadBlocklist } from "@/lib/campaigns/blocklist";
import {
  MAX_CAMPAIGN_DAILY_LIMIT,
  MAX_DELAY_DAYS,
  MAX_IMPORT_ROWS,
  MAX_STEP_BODY_CHARS,
  MAX_STEPS,
  MAX_SUBJECT_CHARS,
  MAX_VARIANTS,
} from "@/lib/campaigns/constants";
import {
  BUILTIN_PLACEHOLDERS,
  normalizeFieldKey,
  usedPlaceholders,
} from "@/lib/campaigns/render";
import { composeTestEmail } from "@/lib/campaigns/test-email";
import { isValidTimeZone } from "@/lib/campaigns/time";
import { parseGender } from "@/lib/email/salutation";
import { CONTACT_CATEGORIES, COMMUNICATION_STATUSES } from "@/lib/constants";
import { getContactStatuses } from "@/lib/contact-status";
import { checkProjectRole, type CurrentUser } from "@/lib/dal";
import type {
  CampaignRow,
  CampaignStatus,
  Database,
  LeadStatus,
  StepVariant,
} from "@/lib/database.types";
import { isEmptyHtml, sanitizeEmailHtml } from "@/lib/email/html";
import {
  restoreInlineImages,
  storeInlineImages,
} from "@/lib/email/stored-images";
import { matchesSearch } from "@/lib/search-text";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { cleanText, isId, isOneOf, normalizeEmail } from "@/lib/validate";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";

type Client = SupabaseClient<Database>;

const CHUNK = 300;
// Najviše kontakata koje filter "Dodaj iz kontakata" razmatra odjednom
const MAX_FILTER_CONTACTS = 20_000;

function revalidateCampaign(id?: number) {
  revalidatePath("/kampanje");
  if (id) revalidatePath(`/kampanje/${id}`);
}

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

type Access =
  | { ok: true; me: CurrentUser; campaign: CampaignRow; supabase: Client }
  | { ok: false; error: string };

// Kampanjama upravljaju admin i urednik, i to samo na projektu na kom rade
async function campaignAccess(id: number): Promise<Access> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;
  if (!isId(id)) return { ok: false, error: "Nepoznata kampanja." };

  const supabase = createClient();
  const { data: campaign } = await supabase
    .from("campaigns")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!campaign || campaign.project_id !== ctx.project.id) {
    return { ok: false, error: "Kampanja ne postoji na ovom projektu." };
  }

  return { ok: true, me: ctx.user, campaign, supabase };
}

// --- Kampanja ---

export async function createCampaign(
  name: string,
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const ctx = await checkProjectRole("admin", "editor");
  if (!ctx.ok) return ctx;

  const clean = cleanText(name, 120);
  if (!clean) return { ok: false, error: "Unesi naziv kampanje." };

  const supabase = createClient();
  const { data, error } = await supabase
    .from("campaigns")
    .insert({
      project_id: ctx.project.id,
      name: clean,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (error || !data)
    return { ok: false, error: "Greška pri pravljenju kampanje." };

  // Prazan prvi korak, da editor sekvence ima od čega da krene
  await supabase.from("campaign_steps").insert({
    campaign_id: data.id,
    position: 1,
    delay_days: 0,
    same_thread: false,
    variants: [{ subject: "", body: "" }],
  });

  revalidateCampaign();
  return { ok: true, id: data.id };
}

export type CampaignSettingsInput = {
  name: string;
  timezone: string;
  sendDays: number[];
  windowStart: number;
  windowEnd: number;
  dailyLimit: number;
  newLeadsDailyLimit: number | null;
  stopOnReply: boolean;
  stopOnAutoReply: boolean;
  trackOpens: boolean;
  trackClicks: boolean;
  unsubscribeLink: boolean;
  textOnly: boolean;
  accountIds: number[];
};

function isIntIn(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

export async function updateCampaignSettings(
  id: number,
  input: CampaignSettingsInput,
): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const { supabase } = access;

  const name = cleanText(input.name, 120);
  if (!name) return { ok: false, error: "Unesi naziv kampanje." };
  if (!isValidTimeZone(input.timezone)) {
    return { ok: false, error: "Nepoznata vremenska zona." };
  }

  const days = [...new Set(input.sendDays)].filter((d) => isIntIn(d, 1, 7));
  if (days.length === 0) {
    return { ok: false, error: "Izaberi bar jedan dan za slanje." };
  }
  if (
    !isIntIn(input.windowStart, 0, 1439) ||
    !isIntIn(input.windowEnd, 1, 1440) ||
    input.windowEnd <= input.windowStart
  ) {
    return { ok: false, error: "Vreme slanja „do” mora biti posle „od”." };
  }
  if (!isIntIn(input.dailyLimit, 1, MAX_CAMPAIGN_DAILY_LIMIT)) {
    return {
      ok: false,
      error: `Dnevni limit mora biti između 1 i ${MAX_CAMPAIGN_DAILY_LIMIT}.`,
    };
  }
  if (
    input.newLeadsDailyLimit !== null &&
    !isIntIn(input.newLeadsDailyLimit, 1, MAX_CAMPAIGN_DAILY_LIMIT)
  ) {
    return { ok: false, error: "Neispravan limit novih leadova." };
  }

  const accountIds = [...new Set(input.accountIds)].filter(isId);
  if (accountIds.length > 0) {
    const { data: known } = await supabase
      .from("email_accounts")
      .select("id")
      .in("id", accountIds);
    if ((known ?? []).length !== accountIds.length) {
      return { ok: false, error: "Neki od izabranih naloga više ne postoji." };
    }
  }

  const { error } = await supabase
    .from("campaigns")
    .update({
      name,
      timezone: input.timezone,
      send_days: days.sort(),
      window_start: input.windowStart,
      window_end: input.windowEnd,
      daily_limit: input.dailyLimit,
      new_leads_daily_limit: input.newLeadsDailyLimit,
      stop_on_reply: !!input.stopOnReply,
      stop_on_auto_reply: !!input.stopOnAutoReply,
      track_opens: !!input.trackOpens,
      track_clicks: !!input.trackClicks,
      unsubscribe_link: !!input.unsubscribeLink,
      text_only: !!input.textOnly,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) return { ok: false, error: "Greška pri čuvanju podešavanja." };

  // Nalozi: zameni ceo spisak
  await supabase.from("campaign_accounts").delete().eq("campaign_id", id);
  if (accountIds.length > 0) {
    const { error: linkError } = await supabase
      .from("campaign_accounts")
      .insert(
        accountIds.map((accountId) => ({
          campaign_id: id,
          account_id: accountId,
        })),
      );
    if (linkError) return { ok: false, error: "Greška pri čuvanju naloga." };
  }

  revalidateCampaign(id);
  return { ok: true, message: "Podešavanja su sačuvana." };
}

export type SequenceStepInput = {
  delayDays: number;
  sameThread: boolean;
  variants: StepVariant[];
};

export async function saveCampaignSequence(
  id: number,
  steps: SequenceStepInput[],
): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const { supabase } = access;

  if (!Array.isArray(steps) || steps.length === 0) {
    return { ok: false, error: "Niz mora imati bar jedan korak." };
  }
  if (steps.length > MAX_STEPS) {
    return { ok: false, error: `Najviše ${MAX_STEPS} koraka.` };
  }

  const rows: Database["public"]["Tables"]["campaign_steps"]["Insert"][] = [];

  for (const [index, step] of steps.entries()) {
    const position = index + 1;
    if (position > 1 && !isIntIn(step.delayDays, 0, MAX_DELAY_DAYS)) {
      return {
        ok: false,
        error: `Korak ${position}: čekanje mora biti između 0 i ${MAX_DELAY_DAYS} dana.`,
      };
    }

    const variants = (step.variants ?? []).slice(0, MAX_VARIANTS);
    if (variants.length === 0) {
      return { ok: false, error: `Korak ${position} nema tekst.` };
    }

    const cleanVariants: StepVariant[] = [];
    for (const variant of variants) {
      const subject = (variant.subject ?? "")
        .trim()
        .slice(0, MAX_SUBJECT_CHARS);
      const rawBody = variant.body ?? "";
      if (rawBody.length > MAX_STEP_BODY_CHARS * 10) {
        return { ok: false, error: `Korak ${position}: tekst je prevelik.` };
      }
      const sanitized = sanitizeEmailHtml(rawBody);
      if (isEmptyHtml(sanitized)) {
        return {
          ok: false,
          error: `Korak ${position}: tekst mejla je prazan.`,
        };
      }

      // Slike iz teksta idu u email_images, korak čuva samo reference
      const stored = await storeInlineImages(supabase, sanitized);
      if (!stored.ok) {
        return {
          ok: false,
          error: "Slike iz teksta nisu mogle da se sačuvaju.",
        };
      }
      if (stored.html.length > MAX_STEP_BODY_CHARS) {
        return { ok: false, error: `Korak ${position}: tekst je predugačak.` };
      }

      cleanVariants.push({ subject, body: stored.html });
    }

    const sameThread = position > 1 && !!step.sameThread;
    if (!sameThread && cleanVariants.some((v) => !v.subject)) {
      return {
        ok: false,
        error:
          position === 1
            ? "Prvi mejl mora imati naslov."
            : `Korak ${position}: unesi naslov ili ga pošalji kao odgovor u istoj niti.`,
      };
    }

    rows.push({
      campaign_id: id,
      position,
      delay_days: position === 1 ? 0 : step.delayDays,
      same_thread: sameThread,
      variants: cleanVariants,
    });
  }

  const { error: deleteError } = await supabase
    .from("campaign_steps")
    .delete()
    .eq("campaign_id", id);
  if (deleteError) return { ok: false, error: "Greška pri čuvanju niza." };

  const { error } = await supabase.from("campaign_steps").insert(rows);
  if (error) return { ok: false, error: "Greška pri čuvanju niza." };

  revalidateCampaign(id);
  return { ok: true, message: "Niz mejlova je sačuvan." };
}

// Provera pre pokretanja — vraća spisak problema koje treba rešiti
async function launchProblems(
  supabase: Client,
  campaign: CampaignRow,
): Promise<string[]> {
  const problems: string[] = [];

  const [{ data: steps }, { data: links }, { count: leads }, customKeys] =
    await Promise.all([
      supabase
        .from("campaign_steps")
        .select("position, variants")
        .eq("campaign_id", campaign.id)
        .order("position"),
      supabase
        .from("campaign_accounts")
        .select("email_accounts(status)")
        .eq("campaign_id", campaign.id),
      supabase
        .from("campaign_leads")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", campaign.id)
        .eq("status", "active"),
      leadCustomKeys(supabase, campaign.id),
    ]);

  if (!steps?.length) problems.push("Niz nema nijedan korak.");
  if (!links?.some((l) => l.email_accounts?.status === "active")) {
    problems.push("Izaberi bar jedan ispravan nalog za slanje (Podešavanja).");
  }
  if (!leads) problems.push("Kampanja nema nijednog leada u toku.");

  const known = new Set([...BUILTIN_PLACEHOLDERS, ...customKeys]);
  const unknown = new Set<string>();
  for (const step of steps ?? []) {
    for (const variant of step.variants) {
      for (const key of [
        ...usedPlaceholders(variant.subject),
        ...usedPlaceholders(variant.body),
      ]) {
        if (!known.has(key)) unknown.add(key);
      }
    }
  }
  if (unknown.size > 0) {
    problems.push(
      `Nepoznati placeholderi: ${[...unknown].map((k) => `{{${k}}}`).join(", ")} — dodaj ih kao kolone u CSV ili im daj rezervnu vrednost ({{polje | tekst}}).`,
    );
  }

  return problems;
}

async function leadCustomKeys(supabase: Client, campaignId: number) {
  const { data } = await supabase
    .from("campaign_leads")
    .select("custom_fields")
    .eq("campaign_id", campaignId)
    .limit(500);

  const keys = new Set<string>();
  for (const row of data ?? []) {
    for (const key of Object.keys(row.custom_fields ?? {})) keys.add(key);
  }
  return keys;
}

export async function setCampaignStatus(
  id: number,
  status: Extract<CampaignStatus, "active" | "paused">,
): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const { supabase, campaign } = access;

  if (status === "active") {
    const problems = await launchProblems(supabase, campaign);
    if (problems.length > 0) return { ok: false, error: problems.join(" ") };
  }

  const { error } = await supabase
    .from("campaigns")
    .update({
      status,
      started_at:
        status === "active"
          ? (campaign.started_at ?? new Date().toISOString())
          : campaign.started_at,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) return { ok: false, error: "Greška pri promeni statusa." };

  revalidateCampaign(id);
  return {
    ok: true,
    message:
      status === "active"
        ? "Kampanja je pokrenuta — mejlovi kreću u prvom terminu rasporeda."
        : "Kampanja je pauzirana.",
  };
}

export async function deleteCampaign(id: number): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;

  if (access.campaign.status === "active") {
    return { ok: false, error: "Pauziraj kampanju pre brisanja." };
  }

  const { error } = await access.supabase
    .from("campaigns")
    .delete()
    .eq("id", id);
  if (error) return { ok: false, error: "Greška pri brisanju kampanje." };

  revalidateCampaign();
  return {
    ok: true,
    message:
      "Kampanja je obrisana. Poslati mejlovi ostaju u istoriji kontakata.",
  };
}

export async function duplicateCampaign(
  id: number,
): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const { supabase, campaign, me } = access;

  const { data: copy, error } = await supabase
    .from("campaigns")
    .insert({
      project_id: campaign.project_id,
      name: `${campaign.name} (kopija)`.slice(0, 120),
      timezone: campaign.timezone,
      send_days: campaign.send_days,
      window_start: campaign.window_start,
      window_end: campaign.window_end,
      daily_limit: campaign.daily_limit,
      new_leads_daily_limit: campaign.new_leads_daily_limit,
      stop_on_reply: campaign.stop_on_reply,
      stop_on_auto_reply: campaign.stop_on_auto_reply,
      track_opens: campaign.track_opens,
      track_clicks: campaign.track_clicks,
      unsubscribe_link: campaign.unsubscribe_link,
      text_only: campaign.text_only,
      created_by: me.id,
    })
    .select("id")
    .single();

  if (error || !copy) return { ok: false, error: "Greška pri kopiranju." };

  const [{ data: steps }, { data: links }] = await Promise.all([
    supabase.from("campaign_steps").select("*").eq("campaign_id", id),
    supabase
      .from("campaign_accounts")
      .select("account_id")
      .eq("campaign_id", id),
  ]);

  if (steps?.length) {
    await supabase.from("campaign_steps").insert(
      steps.map((s) => ({
        campaign_id: copy.id,
        position: s.position,
        delay_days: s.delay_days,
        same_thread: s.same_thread,
        variants: s.variants,
      })),
    );
  }
  if (links?.length) {
    await supabase
      .from("campaign_accounts")
      .insert(
        links.map((l) => ({ campaign_id: copy.id, account_id: l.account_id })),
      );
  }

  revalidateCampaign();
  return { ok: true, id: copy.id };
}

// --- Leadovi ---

export type ContactFilter = {
  category: string | null; // "none" = bez kategorije
  status: string | null; // "none" = bez statusa / nije kontaktiran
  search: string;
  // Preskoči kontakte koji su već u nekoj drugoj aktivnoj kampanji
  skipInOtherCampaigns: boolean;
};

async function filterContacts(
  supabase: Client,
  projectId: number,
  campaignId: number,
  filter: ContactFilter,
): Promise<{ id: number; email: string }[]> {
  const category =
    filter.category && isOneOf(filter.category, CONTACT_CATEGORIES)
      ? filter.category
      : null;

  const data = await fetchAll((from, to) => {
    let query = supabase
      .from("contacts")
      .select("id, email, first_name, last_name, company, job_title, city")
      .not("email", "is", null)
      .neq("email", "");
    if (filter.category === "none") query = query.is("category", null);
    else if (category) query = query.eq("category", category);
    return query.order("id").range(from, to);
  }, MAX_FILTER_CONTACTS);

  let contacts = data
    .map((c) => ({ ...c, email: normalizeEmail(c.email ?? "") }))
    .filter((c): c is typeof c & { email: string } => !!c.email);

  if (filter.search.trim()) {
    contacts = contacts.filter((c) =>
      matchesSearch(
        [c.first_name, c.last_name, c.company, c.email, c.job_title, c.city],
        filter.search,
      ),
    );
  }

  if (filter.status) {
    const statuses = new Map<number, string | null>();
    for (const part of chunks(contacts.map((c) => c.id))) {
      const map = await getContactStatuses(supabase, projectId, part);
      for (const [contactId, row] of map) {
        statuses.set(contactId, row.communication_status);
      }
    }
    contacts = contacts.filter((c) => {
      const status = statuses.get(c.id) ?? null;
      return filter.status === "none"
        ? status === null || status === "Nije kontaktiran"
        : status === filter.status;
    });
  }

  if (filter.skipInOtherCampaigns && contacts.length > 0) {
    const busy = new Set<number>();
    const { data: running } = await supabase
      .from("campaigns")
      .select("id")
      .eq("project_id", projectId)
      .in("status", ["active", "paused", "draft"])
      .neq("id", campaignId);
    const runningIds = (running ?? []).map((c) => c.id);

    if (runningIds.length > 0) {
      for (const part of chunks(contacts.map((c) => c.id))) {
        const { data: leads } = await supabase
          .from("campaign_leads")
          .select("contact_id")
          .in("campaign_id", runningIds)
          .in("status", ["active", "paused"])
          .in("contact_id", part);
        for (const lead of leads ?? []) busy.add(lead.contact_id);
      }
    }
    contacts = contacts.filter((c) => !busy.has(c.id));
  }

  // Isti mejl na dva kontakta (duplikat u bazi) — šalje se samo jednom
  const seen = new Set<string>();
  return contacts.filter((c) => {
    if (seen.has(c.email)) return false;
    seen.add(c.email);
    return true;
  });
}

function validFilter(filter: ContactFilter): string | null {
  if (
    filter.status &&
    filter.status !== "none" &&
    !isOneOf(filter.status, COMMUNICATION_STATUSES)
  ) {
    return "Nepoznat status.";
  }
  return null;
}

export async function countContactsForCampaign(
  id: number,
  filter: ContactFilter,
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const invalid = validFilter(filter);
  if (invalid) return { ok: false, error: invalid };

  const contacts = await filterContacts(
    access.supabase,
    access.campaign.project_id,
    id,
    filter,
  );
  return { ok: true, count: contacts.length };
}

async function insertLeads(
  supabase: Client,
  campaignId: number,
  leads: {
    contact_id: number;
    email: string;
    custom_fields?: Record<string, string>;
  }[],
): Promise<{ added: number; skipped: number }> {
  const blocklist = await loadBlocklist(supabase);
  const isBlocked = (email: string) => blocklist.has(email);

  let added = 0;
  let skipped = 0;
  const allowed = leads.filter((lead) => {
    if (isBlocked(lead.email)) {
      skipped += 1;
      return false;
    }
    return true;
  });

  for (const part of chunks(allowed, 500)) {
    const { data, error } = await supabase
      .from("campaign_leads")
      .upsert(
        part.map((lead) => ({
          campaign_id: campaignId,
          contact_id: lead.contact_id,
          email: lead.email,
          custom_fields: lead.custom_fields ?? {},
        })),
        { onConflict: "campaign_id,contact_id", ignoreDuplicates: true },
      )
      .select("id");
    if (error) throw new Error(error.message);
    added += data?.length ?? 0;
    skipped += part.length - (data?.length ?? 0);
  }

  return { added, skipped };
}

export async function addContactsToCampaign(
  id: number,
  filter: ContactFilter,
): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const invalid = validFilter(filter);
  if (invalid) return { ok: false, error: invalid };

  const contacts = await filterContacts(
    access.supabase,
    access.campaign.project_id,
    id,
    filter,
  );
  if (contacts.length === 0) {
    return { ok: false, error: "Nijedan kontakt ne odgovara izboru." };
  }

  try {
    const { added, skipped } = await insertLeads(
      access.supabase,
      id,
      contacts.map((c) => ({ contact_id: c.id, email: c.email })),
    );
    revalidateCampaign(id);
    return {
      ok: true,
      message: `Dodato leadova: ${added}.${skipped ? ` Preskočeno (već u kampanji ili blokirano): ${skipped}.` : ""}`,
    };
  } catch {
    return { ok: false, error: "Greška pri dodavanju leadova." };
  }
}

// Dodavanje izabranih kontakata (npr. iz tabele kontakata)
export async function addContactIdsToCampaign(
  id: number,
  contactIds: number[],
): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;

  const ids = [...new Set(contactIds)].filter(isId).slice(0, MAX_IMPORT_ROWS);
  if (ids.length === 0)
    return { ok: false, error: "Nije izabran nijedan kontakt." };

  const contacts: { contact_id: number; email: string }[] = [];
  for (const part of chunks(ids)) {
    const { data } = await access.supabase
      .from("contacts")
      .select("id, email")
      .in("id", part);
    for (const c of data ?? []) {
      const email = normalizeEmail(c.email ?? "");
      if (email) contacts.push({ contact_id: c.id, email });
    }
  }

  const withoutEmail = ids.length - contacts.length;

  try {
    const { added, skipped } = await insertLeads(access.supabase, id, contacts);
    revalidateCampaign(id);
    return {
      ok: true,
      message: `Dodato u kampanju: ${added}.${skipped ? ` Već u kampanji ili blokirano: ${skipped}.` : ""}${withoutEmail ? ` Bez mejla: ${withoutEmail}.` : ""}`,
    };
  } catch {
    return { ok: false, error: "Greška pri dodavanju leadova." };
  }
}

export type ImportLeadRow = {
  email: string;
  first_name?: string;
  last_name?: string;
  company?: string;
  job_title?: string;
  city?: string;
  phone?: string;
  gender?: string;
  vocative?: string;
  custom?: Record<string, string>;
};

// CSV import: postojeći kontakt se nalazi po mejlu, nepostojeći se pravi.
// Dodatne kolone postaju placeholderi ({{naziv_kolone}}).
export async function importCampaignLeads(
  id: number,
  rows: ImportLeadRow[],
): Promise<
  | {
      ok: true;
      added: number;
      created: number;
      skipped: number;
      invalid: number;
    }
  | { ok: false; error: string }
> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const { supabase } = access;

  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, error: "Fajl nema nijedan red." };
  }
  if (rows.length > 1000) {
    return { ok: false, error: "Najviše 1000 redova po slanju." };
  }

  let invalid = 0;
  const byEmail = new Map<string, ImportLeadRow & { email: string }>();
  for (const row of rows) {
    const email = normalizeEmail(String(row.email ?? ""));
    if (!email) {
      invalid += 1;
      continue;
    }
    if (!byEmail.has(email)) byEmail.set(email, { ...row, email });
  }

  const emails = [...byEmail.keys()];
  const contactByEmail = new Map<string, number>();

  for (const part of chunks(emails, 150)) {
    // Stariji kontakti umeju da imaju mejl sa velikim slovima
    const variants = [
      ...new Set([...part, ...part.map((e) => byEmail.get(e)?.email ?? e)]),
    ];
    const { data } = await supabase
      .from("contacts")
      .select("id, email")
      .in("email", variants)
      .order("created_at", { ascending: true });
    for (const c of data ?? []) {
      const key = c.email?.toLowerCase();
      if (key && !contactByEmail.has(key)) contactByEmail.set(key, c.id);
    }
  }

  const missing = emails.filter((e) => !contactByEmail.has(e));
  let created = 0;
  for (const part of chunks(missing, 200)) {
    const { data, error } = await supabase
      .from("contacts")
      .insert(
        part.map((email) => {
          const row = byEmail.get(email)!;
          return {
            email,
            first_name: cleanText(row.first_name, 100),
            last_name: cleanText(row.last_name, 100),
            company: cleanText(row.company, 200),
            job_title: cleanText(row.job_title, 200),
            city: cleanText(row.city, 100),
            phone: cleanText(row.phone, 50),
            gender: parseGender(row.gender),
            vocative: cleanText(row.vocative, 100),
          };
        }),
      )
      .select("id, email");
    if (error) return { ok: false, error: "Greška pri pravljenju kontakata." };
    for (const c of data ?? []) {
      if (c.email) contactByEmail.set(c.email.toLowerCase(), c.id);
    }
    created += data?.length ?? 0;
  }

  // Pol i vokativ iz CSV-a važe i za postojeće kontakte (ispravka
  // oslovljavanja je obično i razlog za tu kolonu)
  const createdNow = new Set(missing);
  const salutationUpdates = emails.flatMap((email) => {
    const row = byEmail.get(email)!;
    const contactId = contactByEmail.get(email);
    const gender = parseGender(row.gender);
    const vocative = cleanText(row.vocative, 100);
    if (!contactId || createdNow.has(email) || (!gender && !vocative))
      return [];
    return [
      {
        contactId,
        patch: {
          ...(gender ? { gender } : {}),
          ...(vocative ? { vocative } : {}),
        },
      },
    ];
  });
  for (const part of chunks(salutationUpdates, 20)) {
    await Promise.all(
      part.map(({ contactId, patch }) =>
        supabase.from("contacts").update(patch).eq("id", contactId),
      ),
    );
  }

  const leads = emails
    .filter((email) => contactByEmail.has(email))
    .map((email) => {
      const custom: Record<string, string> = {};
      for (const [rawKey, rawValue] of Object.entries(
        byEmail.get(email)?.custom ?? {},
      ).slice(0, 30)) {
        const key = normalizeFieldKey(rawKey);
        const value = String(rawValue ?? "")
          .trim()
          .slice(0, 1000);
        if (key && value) custom[key] = value;
      }
      return {
        contact_id: contactByEmail.get(email)!,
        email,
        custom_fields: custom,
      };
    });

  try {
    const { added, skipped } = await insertLeads(supabase, id, leads);
    revalidateCampaign(id);
    revalidatePath("/contacts");
    return { ok: true, added, created, skipped, invalid };
  } catch {
    return { ok: false, error: "Greška pri dodavanju leadova." };
  }
}

export type LeadAction = "pause" | "resume" | "remove" | "restart";

export async function updateCampaignLeads(
  id: number,
  leadIds: number[],
  action: LeadAction,
): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const { supabase } = access;

  const ids = [...new Set(leadIds)].filter(isId);
  if (ids.length === 0)
    return { ok: false, error: "Nije izabran nijedan lead." };

  for (const part of chunks(ids)) {
    const base = supabase.from("campaign_leads");
    const { error } =
      action === "remove"
        ? await base.delete().eq("campaign_id", id).in("id", part)
        : action === "pause"
          ? await base
              .update({ status: "paused" })
              .eq("campaign_id", id)
              .eq("status", "active")
              .in("id", part)
          : action === "resume"
            ? await base
                .update({
                  status: "active",
                  next_send_at: new Date().toISOString(),
                })
                .eq("campaign_id", id)
                .in("status", ["paused", "error"] as LeadStatus[])
                .in("id", part)
            : // Ponovo od prvog koraka (npr. posle ispravke adrese)
              await base
                .update({
                  status: "active",
                  next_step: 1,
                  next_send_at: new Date().toISOString(),
                  attempts: 0,
                  last_error: null,
                  account_id: null,
                })
                .eq("campaign_id", id)
                .in("id", part);
    if (error) return { ok: false, error: "Greška pri izmeni leadova." };
  }

  revalidateCampaign(id);
  const labels: Record<LeadAction, string> = {
    pause: "Leadovi su pauzirani.",
    resume: "Leadovi su nastavljeni.",
    remove: "Leadovi su uklonjeni iz kampanje.",
    restart: "Leadovi kreću ispočetka.",
  };
  return { ok: true, message: labels[action] };
}

// --- Probni mejl ---

export async function sendCampaignTestEmail(
  id: number,
  input: {
    position: number;
    // Naslov i tekst iz editora (i kad nisu sačuvani)
    subject: string;
    body: string;
    to: string;
    accountId: number;
  },
): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const { supabase, me } = access;

  const to = normalizeEmail(input.to ?? "") ?? normalizeEmail(me.email);
  if (!to) return { ok: false, error: "Unesi adresu za probni mejl." };
  if (!isId(input.accountId)) return { ok: false, error: "Izaberi nalog." };
  if (
    typeof input.subject !== "string" ||
    typeof input.body !== "string" ||
    input.subject.length > MAX_SUBJECT_CHARS ||
    input.body.length > MAX_STEP_BODY_CHARS
  ) {
    return { ok: false, error: "Naslov ili tekst je predugačak." };
  }
  const position =
    Number.isInteger(input.position) && input.position >= 1
      ? input.position
      : 1;

  const [{ data: account }, { data: sample }] = await Promise.all([
    supabase
      .from("email_accounts")
      .select("*")
      .eq("id", input.accountId)
      .maybeSingle(),
    supabase
      .from("campaign_leads")
      .select(
        "id, custom_fields, contacts(first_name, last_name, company, job_title, city, gender, vocative)",
      )
      .eq("campaign_id", id)
      .order("id")
      .limit(1)
      .maybeSingle(),
  ]);

  if (!account) return { ok: false, error: "Nalog ne postoji." };
  if (account.status === "broken") {
    return {
      ok: false,
      error:
        "Veza sa nalogom je prekinuta — poveži ga ponovo u Email nalozima.",
    };
  }

  // Slike sačuvane u bazi (crhub-img:) se vraćaju pre sastavljanja mejla
  const body = await restoreInlineImages(supabase, input.body);
  const composed = composeTestEmail({
    subject: input.subject,
    body,
    position,
    contact: sample?.contacts ?? TEST_SAMPLE_CONTACT,
    custom: sample?.custom_fields ?? {},
    seedId: sample?.id ?? 1,
    sender: { full_name: account.from_name, email: account.email },
    signature: account.signature,
    textOnly: access.campaign.text_only,
  });
  if (!composed.ok) return composed;

  const result = await sendFromAccount(account, {
    to,
    cc: [],
    bcc: [],
    subject: composed.subject,
    bodyText: composed.bodyText,
    bodyHtml: composed.bodyHtml,
    inlineImages: composed.inlineImages,
  });

  if (!result.ok)
    return { ok: false, error: `Slanje nije uspelo: ${result.error}` };
  const warning = composed.unresolved.length
    ? ` Pažnja: prvi lead nema ${composed.unresolved.map((k) => `{{${k}}}`).join(", ")}.`
    : "";
  return { ok: true, message: `Probni mejl je poslat na ${to}.${warning}` };
}

// Primer kontakta za probu dok kampanja nema nijednog leada
const TEST_SAMPLE_CONTACT = {
  first_name: "Petar",
  last_name: "Petrović",
  company: "Primer d.o.o.",
  job_title: "Direktor",
  city: "Beograd",
};
