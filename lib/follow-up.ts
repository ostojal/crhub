import "server-only";

import { NOT_NOTE_FILTER, SEND_WEEKDAYS } from "@/lib/constants";
import { getContactStatuses, setContactsStatus } from "@/lib/contact-status";
import type { CurrentUser } from "@/lib/dal";
import type { CommunicationStatus, Database } from "@/lib/database.types";
import { isoDay } from "@/lib/dates";
import { chunks, fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";

type Client = SupabaseClient<Database>;

// Podsetnici rade za projekte do 5000 kontakata, a svaki kontakt može da ima
// više mejlova i poziva
const ROW_LIMIT = 30_000;

function isoWeekday(day: string): number {
  // Ponoć UTC nad čistim datumom — nema pomeranja koje bi promenilo dan
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

// N-ti radni dan posle zadatog datuma. Sam datum se ne broji, pa mejl poslat
// u utorak sa 3 dana dospeva u ponedeljak (sreda, četvrtak, ponedeljak).
export function addWorkingDays(day: string, count: number): string {
  const cursor = new Date(`${day}T00:00:00Z`);
  let remaining = count;

  while (remaining > 0) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (SEND_WEEKDAYS.has(isoWeekday(cursor.toISOString().slice(0, 10)))) {
      remaining -= 1;
    }
  }

  return cursor.toISOString().slice(0, 10);
}

// Da li je od poslednjeg kontaktiranja prošlo dovoljno radnih dana
export function isDue(lastAt: string, days: number, now = new Date()): boolean {
  return addWorkingDays(isoDay(lastAt), days) <= isoDay(now);
}

// Koliko je radnih dana prošlo — služi samo za prikaz ("poslat pre 3 radna dana")
export function workingDaysSince(lastAt: string, now = new Date()): number {
  const today = isoDay(now);
  const cursor = new Date(`${isoDay(lastAt)}T00:00:00Z`);
  let count = 0;

  for (;;) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.toISOString().slice(0, 10);
    if (day > today) return count;
    if (SEND_WEEKDAYS.has(isoWeekday(day))) count += 1;
  }
}

export type FollowUpSettings = {
  followUpEnabled: boolean;
  followUpDays: number;
  callReminderEnabled: boolean;
  callReminderDays: number;
};

export const DEFAULT_FOLLOW_UP_SETTINGS: FollowUpSettings = {
  followUpEnabled: true,
  followUpDays: 3,
  callReminderEnabled: true,
  callReminderDays: 3,
};

// Ako tabela još nije napravljena (db/follow-up.sql nije pokrenut), vraćaju se
// podrazumevane vrednosti umesto da stranica pukne
export async function getFollowUpSettings(
  supabase: Client = createClient(),
): Promise<FollowUpSettings> {
  const { data } = await supabase
    .from("app_settings")
    .select(
      "follow_up_enabled, follow_up_days, call_reminder_enabled, call_reminder_days",
    )
    .limit(1)
    .maybeSingle();

  if (!data) return DEFAULT_FOLLOW_UP_SETTINGS;

  return {
    followUpEnabled: data.follow_up_enabled,
    followUpDays: data.follow_up_days,
    callReminderEnabled: data.call_reminder_enabled,
    callReminderDays: data.call_reminder_days,
  };
}

export type FollowUpItem = {
  contactId: number;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  lastContactAt: string;
  workingDaysAgo: number;
};

export type FollowUpQueue = {
  followUp: FollowUpItem[];
  call: FollowUpItem[];
};

type LastContact = {
  contact_id: number;
  lastAt: string;
  status: CommunicationStatus | null;
};

// Ručno evidentirana kontaktiranja ulaze u follow up tek od uvođenja
// podsetnika. Starija istorija se namerno ne budi — inače bi svima odjednom
// iskočile desetine kontakata kontaktiranih pre nego što je tok uopšte
// postojao. Mejlovi poslati iz aplikacije nemaju ovo ograničenje.
const MANUAL_ANCHOR_SINCE = "2026-07-31T00:00:00+02:00";

// Poslednje kontaktiranje po kontaktu, unutar jednog projekta: mejl poslat iz
// aplikacije ili ručno evidentirano kontaktiranje (od MANUAL_ANCHOR_SINCE
// naovamo), šta je novije.
// userId izostavljen = svi korisnici (koristi ga cron).
async function loadLastContacts(
  supabase: Client,
  projectId: number,
  userId?: number,
): Promise<LastContact[]> {
  const [emails, interactions] = await Promise.all([
    fetchAll((from, to) => {
      const query = supabase
        .from("emails")
        .select("contact_id, sent_at")
        .eq("project_id", projectId)
        .eq("status", "sent")
        .not("contact_id", "is", null)
        .not("sent_at", "is", null);
      if (userId !== undefined) query.eq("user_id", userId);
      return query.order("id", { ascending: false }).range(from, to);
    }, ROW_LIMIT),
    // Beleška nije kontaktiranje, pa ne pomera rok za follow up
    fetchAll((from, to) => {
      const query = supabase
        .from("interactions")
        .select("contact_id, created_at")
        .eq("project_id", projectId)
        .not("contact_id", "is", null)
        .or(NOT_NOTE_FILTER)
        .gte("created_at", MANUAL_ANCHOR_SINCE);
      if (userId !== undefined) query.eq("user_id", userId);
      return query.order("id", { ascending: false }).range(from, to);
    }, ROW_LIMIT),
  ]);

  const lastAt = new Map<number, string>();
  const consider = (contactId: number | null, at: string | null) => {
    if (contactId === null || !at) return;
    const existing = lastAt.get(contactId);
    if (!existing || existing < at) lastAt.set(contactId, at);
  };
  for (const row of emails) consider(row.contact_id, row.sent_at);
  for (const row of interactions) consider(row.contact_id, row.created_at);

  // Kontakte koje trenutno vodi kampanja ne treba ručno follow up-ovati —
  // kampanja sama šalje naredne korake. Kad se niz završi bez odgovora,
  // kontakt se ovde ponovo pojavljuje (npr. za poziv).
  const inCampaign = await contactsInRunningCampaigns(supabase, projectId, [
    ...lastAt.keys(),
  ]);
  for (const contactId of inCampaign) lastAt.delete(contactId);

  const statuses = await getContactStatuses(supabase, projectId, [
    ...lastAt.keys(),
  ]);

  return [...lastAt].map(([contactId, at]) => ({
    contact_id: contactId,
    lastAt: at,
    status: statuses.get(contactId)?.communication_status ?? null,
  }));
}

type ContactData = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  mobile_phone: string | null;
};

// Podaci kontakata koji stvarno idu na listu; obrisani (u korpi) otpadaju
async function loadContacts(
  supabase: Client,
  contactIds: number[],
): Promise<Map<number, ContactData>> {
  const results = await Promise.all(
    chunks(contactIds).map((part) =>
      supabase
        .from("contacts")
        .select(
          "id, first_name, last_name, company, email, phone, mobile_phone",
        )
        .is("deleted_at", null)
        .in("id", part),
    ),
  );
  const contacts = new Map<number, ContactData>();
  for (const { data } of results) {
    for (const row of data ?? []) contacts.set(row.id, row);
  }
  return contacts;
}

async function contactsInRunningCampaigns(
  supabase: Client,
  projectId: number,
  contactIds: number[],
): Promise<Set<number>> {
  const result = new Set<number>();
  if (contactIds.length === 0) return result;

  // Bez db/campaigns.sql upit vraća grešku — tada nema ni kampanja
  const { data: campaigns } = await supabase
    .from("campaigns")
    .select("id")
    .eq("project_id", projectId)
    .in("status", ["active", "paused"]);
  const campaignIds = (campaigns ?? []).map((c) => c.id);
  if (campaignIds.length === 0) return result;

  // Od leadova ka kontaktima: njih u toku je najčešće manje nego kontakata
  const leads = await fetchAll(
    (from, to) =>
      supabase
        .from("campaign_leads")
        .select("contact_id")
        .in("campaign_id", campaignIds)
        .in("status", ["active", "paused"])
        .order("id")
        .range(from, to),
    ROW_LIMIT,
  );
  const wanted = new Set(contactIds);
  for (const row of leads) {
    if (wanted.has(row.contact_id)) result.add(row.contact_id);
  }

  return result;
}

function toItem(row: LastContact, contact: ContactData): FollowUpItem {
  return {
    contactId: row.contact_id,
    name:
      [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "—",
    company: contact.company || null,
    email: contact.email || null,
    phone: contact.phone || contact.mobile_phone || null,
    lastContactAt: row.lastAt,
    workingDaysAgo: workingDaysSince(row.lastAt),
  };
}

// Kontakti koje je ovaj korisnik kontaktirao na aktivnom projektu, a koji
// čekaju sledeći korak. Vlasništvo ide po tome ko je kontaktirao, ne po
// dodeli — stranica /mejlovi prikazuje rad tog korisnika, pa isto pravilo
// važi i za admina.
export async function getFollowUpQueue(
  me: CurrentUser,
  projectId: number,
): Promise<FollowUpQueue> {
  const supabase = createClient();

  const [settings, rows] = await Promise.all([
    getFollowUpSettings(supabase),
    loadLastContacts(supabase, projectId, me.id),
  ]);

  if (!settings.followUpEnabled && !settings.callReminderEnabled) {
    return { followUp: [], call: [] };
  }

  const followUp: LastContact[] = [];
  const callCandidates: LastContact[] = [];

  for (const row of rows) {
    // "Poslato" uz dospeli rok je zaštita ako cron kasni — sekcija je tačna i
    // pre nego što status bude upisan
    if (
      settings.followUpEnabled &&
      (row.status === "Poslati follow up" ||
        (row.status === "Poslato" && isDue(row.lastAt, settings.followUpDays)))
    ) {
      followUp.push(row);
      continue;
    }

    if (
      settings.callReminderEnabled &&
      row.status === "Poslat follow up" &&
      isDue(row.lastAt, settings.callReminderDays)
    ) {
      callCandidates.push(row);
    }
  }

  // Podsetnik za poziv otpada čim je poziv evidentiran posle follow up-a
  const called = await findCalledSince(
    supabase,
    projectId,
    me.id,
    callCandidates,
  );

  const calls = callCandidates.filter((row) => !called.has(row.contact_id));

  const contacts = await loadContacts(
    supabase,
    [...followUp, ...calls].map((row) => row.contact_id),
  );
  const toItems = (items: LastContact[]) =>
    items
      .sort((a, b) => a.lastAt.localeCompare(b.lastAt))
      .flatMap((row) => {
        const contact = contacts.get(row.contact_id);
        return contact ? [toItem(row, contact)] : [];
      });

  return { followUp: toItems(followUp), call: toItems(calls) };
}

async function findCalledSince(
  supabase: Client,
  projectId: number,
  userId: number,
  rows: LastContact[],
): Promise<Set<number>> {
  if (rows.length === 0) return new Set();

  const oldest = rows.reduce(
    (min, row) => (row.lastAt < min ? row.lastAt : min),
    rows[0].lastAt,
  );

  const calls = await fetchAll(
    (from, to) =>
      supabase
        .from("interactions")
        .select("contact_id, created_at")
        .eq("project_id", projectId)
        .eq("user_id", userId)
        .eq("type", "poziv")
        .not("contact_id", "is", null)
        .gte("created_at", oldest)
        .order("id")
        .range(from, to),
    ROW_LIMIT,
  );

  const lastAtByContact = new Map(
    rows.map((row) => [row.contact_id, row.lastAt]),
  );

  const called = new Set<number>();
  for (const call of calls) {
    if (call.contact_id === null) continue;
    const lastAt = lastAtByContact.get(call.contact_id);
    if (lastAt && call.created_at >= lastAt) called.add(call.contact_id);
  }

  return called;
}

// Cron: kontaktima kojima je istekao rok upisuje "Poslati follow up".
// Posle upisa uslov (status = "Poslato") više ne važi, pa je operacija
// idempotentna i ne radi ništa pri sledećem prolazu.
// Prolazi kroz svaki projekat na kom se radi; arhivirani se preskaču.
export async function promoteDueFollowUps(): Promise<{ promoted: number }> {
  const supabase = createClient();

  const settings = await getFollowUpSettings(supabase);
  if (!settings.followUpEnabled) return { promoted: 0 };

  const { data: projects } = await supabase
    .from("projects")
    .select("id")
    .eq("archived", false);

  let promoted = 0;
  for (const project of projects ?? []) {
    const rows = await loadLastContacts(supabase, project.id);

    const due = rows
      .filter(
        (row) =>
          row.status === "Poslato" && isDue(row.lastAt, settings.followUpDays),
      )
      .map((row) => row.contact_id);
    if (due.length === 0) continue;

    // Bez kontakata u korpi
    const existing = await loadContacts(supabase, due);
    const ids = due.filter((id) => existing.has(id));
    const ok = await setContactsStatus(
      supabase,
      project.id,
      ids,
      { communication_status: "Poslati follow up" },
      "sistem",
    );
    if (ok) promoted += ids.length;
  }

  return { promoted };
}
