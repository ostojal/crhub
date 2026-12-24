"use server";

import { logAudit } from "@/lib/audit";
import { sendFromAccount } from "@/lib/campaigns/accounts";
import { loadBlocklist } from "@/lib/campaigns/blocklist";
import {
  CLOSED_CONTACT_STATUSES,
  LEAD_STATUSES,
  MAX_CAMPAIGN_DAILY_LIMIT,
  MAX_DELAY_DAYS,
  MAX_IMPORT_ROWS,
  MAX_STEP_BODY_CHARS,
  MAX_STEPS,
  MAX_SUBJECT_CHARS,
  MAX_VARIANTS,
} from "@/lib/campaigns/constants";
import { leadSearchTerm } from "@/lib/campaigns/lead-search";
import {
  launchBlockers,
  runPreflight,
  type Preflight,
} from "@/lib/campaigns/preflight";
import {
  normalizeFieldKey,
  renderCampaignText,
  spintaxSeed,
} from "@/lib/campaigns/render";
import { isValidTimeZone } from "@/lib/campaigns/time";
import { parseGender } from "@/lib/email/salutation";
import { getContactCategories } from "@/lib/categories";
import { COMMUNICATION_STATUSES } from "@/lib/constants";
import { getContactStatuses } from "@/lib/contact-status";
import { checkProjectRole, type CurrentUser } from "@/lib/dal";
import type {
  CampaignRow,
  CampaignStatus,
  Database,
  LeadStatus,
  StepVariant,
} from "@/lib/database.types";
import { extractInlineImages, htmlToText, isEmptyHtml } from "@/lib/email/html";
import { sanitizeEmailHtml } from "@/lib/email/sanitize";
import {
  restoreInlineImages,
  storeInlineImages,
} from "@/lib/email/stored-images";
import { matchesSearch } from "@/lib/search-text";
import { chunks, fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { cleanText, isId, isOneOf, normalizeEmail } from "@/lib/validate";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";

type Client = SupabaseClient<Database>;

// Najviše kontakata koje filter "Dodaj iz kontakata" razmatra odjednom
const MAX_FILTER_CONTACTS = 20_000;

function revalidateCampaign(id?: number) {
  revalidatePath("/kampanje");
  if (id) revalidatePath(`/kampanje/${id}`);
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

  // Nalozi: prvo se dodaju novi, pa se tek onda brišu izostavljeni — greška na
  // pola ne sme da ostavi kampanju bez ijednog naloga
  if (accountIds.length > 0) {
    const { error: linkError } = await supabase
      .from("campaign_accounts")
      .upsert(
        accountIds.map((accountId) => ({
          campaign_id: id,
          account_id: accountId,
        })),
        { onConflict: "campaign_id,account_id", ignoreDuplicates: true },
      );
    if (linkError) return { ok: false, error: "Greška pri čuvanju naloga." };
  }
  let unlink = supabase
    .from("campaign_accounts")
    .delete()
    .eq("campaign_id", id);
  if (accountIds.length > 0) {
    unlink = unlink.not("account_id", "in", `(${accountIds.join(",")})`);
  }
  const { error: unlinkError } = await unlink;
  if (unlinkError) return { ok: false, error: "Greška pri čuvanju naloga." };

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

  // Prvo se upisuju novi koraci preko starih, pa se brišu viškovi: ako veza
  // pukne na pola, stari niz ne nestaje
  const { error } = await supabase
    .from("campaign_steps")
    .upsert(rows, { onConflict: "campaign_id,position" });
  if (error) return { ok: false, error: "Greška pri čuvanju niza." };

  const { error: deleteError } = await supabase
    .from("campaign_steps")
    .delete()
    .eq("campaign_id", id)
    .gt("position", rows.length);
  if (deleteError) return { ok: false, error: "Greška pri čuvanju niza." };

  revalidateCampaign(id);
  return { ok: true, message: "Niz mejlova je sačuvan." };
}

// Pregled pre pokretanja: šta sprečava slanje i šta vredi proveriti
export async function checkCampaignLaunch(
  id: number,
): Promise<{ ok: true; preflight: Preflight } | { ok: false; error: string }> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  try {
    return {
      ok: true,
      preflight: await runPreflight(access.supabase, access.campaign),
    };
  } catch (error) {
    console.error("[campaigns] Provera pre pokretanja:", error);
    return { ok: false, error: "Provera nije uspela. Probaj ponovo." };
  }
}

export async function setCampaignStatus(
  id: number,
  status: Extract<CampaignStatus, "active" | "paused">,
): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const { supabase, campaign } = access;

  if (status === "active") {
    const { issues } = await launchBlockers(supabase, campaign);
    if (issues.length > 0) {
      return {
        ok: false,
        error: issues
          .map((i) => [i.title, i.detail].filter(Boolean).join(" "))
          .join(" "),
      };
    }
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

  await logAudit(supabase, {
    action: "campaign.status",
    actor: access.me.email,
    projectId: campaign.project_id,
    subject: campaign.name,
    details: { from: campaign.status, to: status },
  });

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
  const categories = await getContactCategories();
  const category =
    filter.category && categories.some((c) => c.value === filter.category)
      ? filter.category
      : null;

  const data = await fetchAll((from, to) => {
    let query = supabase
      .from("contacts")
      .select("id, email, first_name, last_name, company, job_title, city")
      .is("deleted_at", null)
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
      .is("deleted_at", null)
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

  // Greška u čitanju ne sme da se protumači kao "kontakt ne postoji" — uvoz bi
  // napravio duplikate
  for (const part of chunks(emails, 150)) {
    const { data, error } = await supabase
      .from("contacts")
      .select("id, email")
      .is("deleted_at", null)
      .in("email", part)
      .order("created_at", { ascending: true });
    if (error) return { ok: false, error: "Greška pri čitanju kontakata." };
    for (const c of data ?? []) {
      const key = c.email?.trim().toLowerCase();
      if (key && !contactByEmail.has(key)) contactByEmail.set(key, c.id);
    }
  }
  // Stariji kontakti umeju da imaju mejl sa velikim slovima ili razmakom, pa
  // ih poređenje iznad ne nalazi
  const irregular = await fetchAll((from, to) =>
    supabase
      .from("contacts")
      .select("id, email")
      .is("deleted_at", null)
      .filter("email", "match", "[A-Z[:space:]]")
      .order("id")
      .range(from, to),
  ).catch(() => null);
  if (!irregular) return { ok: false, error: "Greška pri čitanju kontakata." };
  for (const c of irregular) {
    const key = c.email?.trim().toLowerCase();
    if (key && !contactByEmail.has(key)) contactByEmail.set(key, c.id);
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

// ID-jevi svih leadova koji odgovaraju filteru, sa svih strana ("Izaberi sve")
export async function getCampaignLeadIds(
  id: number,
  filter: { status: LeadStatus | null; search: string },
): Promise<{ ok: true; ids: number[] } | { ok: false; error: string }> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;

  const status = filter.status;
  if (status !== null && !isOneOf(status, LEAD_STATUSES)) {
    return { ok: false, error: "Nepoznat status leada." };
  }
  const term = leadSearchTerm(String(filter.search ?? ""));

  try {
    const rows = await fetchAll((from, to) => {
      let query = access.supabase
        .from("campaign_leads")
        .select("id")
        .eq("campaign_id", id);
      if (status) query = query.eq("status", status);
      if (term) query = query.ilike("email", `%${term}%`);
      return query.order("id").range(from, to);
    });
    return { ok: true, ids: rows.map((row) => row.id) };
  } catch {
    return { ok: false, error: "Greška pri čitanju leadova." };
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

  if (action === "restart") return restartLeads(access, ids);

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
          : await base
              .update({
                status: "active",
                next_send_at: new Date().toISOString(),
                attempts: 0,
                last_error: null,
              })
              .eq("campaign_id", id)
              .in("status", ["paused", "error"] as LeadStatus[])
              .in("id", part);
    if (error) return { ok: false, error: "Greška pri izmeni leadova." };
  }

  revalidateCampaign(id);
  const labels: Record<Exclude<LeadAction, "restart">, string> = {
    pause: "Leadovi su pauzirani.",
    resume: "Leadovi su nastavljeni.",
    remove: "Leadovi su uklonjeni iz kampanje.",
  };
  return { ok: true, message: labels[action] };
}

// "Kreni ispočetka": lead ulazi u nov krug niza. Baza ne dozvoljava isti korak
// dvaput u istom krugu (zaštita od duplog slanja), pa bez novog kruga nijedan
// mejl ne bi ni otišao. Adresa se uzima ponovo sa kontakta — ispravka adrese je
// najčešći razlog za ovo dugme.
async function restartLeads(
  access: Extract<Access, { ok: true }>,
  ids: number[],
): Promise<ActionResult> {
  const { supabase, campaign } = access;
  const failed = { ok: false as const, error: "Greška pri izmeni leadova." };

  const blocklist = await loadBlocklist(supabase);
  let restarted = 0;
  let blocked = 0;
  let closed = 0;

  for (const part of chunks(ids)) {
    const { data: leads, error } = await supabase
      .from("campaign_leads")
      .select("id, round, email, contact_id, contacts(email, deleted_at)")
      .eq("campaign_id", campaign.id)
      .in("id", part);
    if (error) return failed;

    const statuses = await getContactStatuses(
      supabase,
      campaign.project_id,
      (leads ?? []).map((lead) => lead.contact_id),
    );

    const patch = {
      status: "active" as const,
      next_step: 1,
      next_send_at: new Date().toISOString(),
      last_sent_at: null,
      replied_at: null,
      attempts: 0,
      last_error: null,
      account_id: null,
    };
    // Leadovi sa istim krugom i istom adresom idu u jednom upitu
    const byRound = new Map<number, number[]>();
    const changed: { id: number; round: number; email: string }[] = [];

    for (const lead of leads ?? []) {
      if (lead.contacts?.deleted_at) continue;
      const email = normalizeEmail(lead.contacts?.email ?? "") ?? lead.email;
      const round = lead.round + 1;
      if (email !== lead.email) changed.push({ id: lead.id, round, email });
      else byRound.set(round, [...(byRound.get(round) ?? []), lead.id]);

      restarted += 1;
      const status = statuses.get(lead.contact_id)?.communication_status;
      if (blocklist.has(email)) blocked += 1;
      else if (
        status &&
        CLOSED_CONTACT_STATUSES.has(status) &&
        (campaign.stop_on_reply || status !== "Dobijen odgovor")
      ) {
        closed += 1;
      }
    }

    const results = await Promise.all([
      ...[...byRound].map(([round, leadIds]) =>
        supabase
          .from("campaign_leads")
          .update({ ...patch, round })
          .in("id", leadIds),
      ),
      ...changed.map(({ id, round, email }) =>
        supabase
          .from("campaign_leads")
          .update({ ...patch, round, email })
          .eq("id", id),
      ),
    ]);
    if (results.some((r) => r.error)) return failed;
  }

  if (restarted === 0) {
    return { ok: false, error: "Kontakti izabranih leadova su u korpi." };
  }

  revalidateCampaign(campaign.id);
  const notes = [`Ispočetka kreće: ${restarted}.`];
  if (closed > 0) {
    notes.push(
      `Neće dobiti mejl jer kontakt već ima ishod u CRM-u (npr. „Dobijen odgovor”): ${closed}. Vrati im status ako ipak treba.`,
    );
  }
  if (blocked > 0) notes.push(`Blokirana adresa: ${blocked}.`);
  if (campaign.status !== "active") {
    notes.push("Kampanja trenutno ne šalje — pokreni je.");
  }
  return { ok: true, message: notes.join(" ") };
}

// --- Probni mejl ---

export async function sendCampaignTestEmail(
  id: number,
  input: { position: number; variant: number; to: string; accountId: number },
): Promise<ActionResult> {
  const access = await campaignAccess(id);
  if (!access.ok) return access;
  const { supabase, me } = access;

  const to = normalizeEmail(input.to ?? "") ?? normalizeEmail(me.email);
  if (!to) return { ok: false, error: "Unesi adresu za probni mejl." };
  if (!isId(input.accountId)) return { ok: false, error: "Izaberi nalog." };

  const [{ data: step }, { data: account }, { data: sample }] =
    await Promise.all([
      supabase
        .from("campaign_steps")
        .select("*")
        .eq("campaign_id", id)
        .eq("position", input.position)
        .maybeSingle(),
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

  if (!step)
    return { ok: false, error: "Sačuvaj niz pre slanja probnog mejla." };
  if (!account) return { ok: false, error: "Nalog ne postoji." };
  const variant = step.variants[input.variant] ?? step.variants[0];
  if (!variant) return { ok: false, error: "Korak nema tekst." };

  const contact = sample?.contacts ?? {
    first_name: "Petar",
    last_name: "Petrović",
    company: "Primer d.o.o.",
    job_title: "Direktor",
    city: "Beograd",
  };
  const render = (text: string, html: boolean) =>
    renderCampaignText(text, {
      contact,
      sender: { full_name: account.from_name, email: account.email },
      custom: sample?.custom_fields ?? {},
      seed: spintaxSeed(sample?.id ?? 1, step.position),
      html,
    });

  let body = render(variant.body, true).replace(
    /\{\{\s*odjava\s*\}\}/gi,
    '<a href="#">odjavite se</a>',
  );
  if (account.signature?.trim()) body = `${body}<br><br>${account.signature}`;
  const html = await restoreInlineImages(supabase, body);
  const { html: mimeHtml, images } = extractInlineImages(html);
  const textOnly = access.campaign.text_only;

  const result = await sendFromAccount(account, {
    to,
    cc: [],
    bcc: [],
    subject: `[PROBA] ${render(variant.subject || "(odgovor u niti)", false)}`,
    bodyText: htmlToText(mimeHtml),
    bodyHtml: textOnly ? null : mimeHtml,
    inlineImages: textOnly ? [] : images,
  });

  if (!result.ok)
    return { ok: false, error: `Slanje nije uspelo: ${result.error}` };
  return { ok: true, message: `Probni mejl je poslat na ${to}.` };
}
