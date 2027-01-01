import "server-only";

import type {
  CampaignRow,
  Database,
  EmailAccountRow,
} from "@/lib/database.types";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { SupabaseClient } from "@supabase/supabase-js";
import { effectiveDailyLimit } from "./accounts";
import { maxIntervalOf } from "./constants";
import { ACCOUNT_LIMIT_TZ } from "./engine";
import { hasTerm, termAllows, type SetTerm } from "./lead-term";
import {
  isInSendHours,
  isInSendWindow,
  nextWindowStart,
  startOfZonedDay,
  zonedIsoDay,
} from "./time";
import { formatIsoDay } from "@/lib/dates";

// Okvirna prognoza sledećih mejlova kampanje za prikaz u Pregledu.
// Prati pravila iz engine.ts (prozor i dani slanja, leadovi sa terminom pre
// ostalih, follow up-ovi pre novih leadova, isti nalog za ceo niz, rotacija po opterećenju, dnevni limiti i
// zagrevanje), ali razmak između mejlova uzima kao sredinu opsega umesto
// nasumičnog i ne zna za druge kampanje na istim nalozima — zato "okvirno".

type Client = SupabaseClient<Database>;

export type ForecastItem = {
  at: string;
  leadId: number;
  email: string;
  name: string | null;
  step: number;
  accountEmail: string;
};

export type CampaignForecast = {
  items: ForecastItem[];
  // Zašto nema (ili nema više) mejlova, kad se to može reći
  note: string | null;
};

const HORIZON_DAYS = 14;
const MAX_ITERATIONS = 5000;
const LEADS_TO_LOAD = 200;
const MINUTE = 60_000;

type SimAccount = {
  row: EmailAccountRow;
  availableAt: number;
  sentToday: number;
  day: string;
};

type SimLead = {
  id: number;
  email: string;
  name: string | null;
  step: number;
  dueAt: number;
  accountId: number | null;
  // Termin slanja koji još važi
  term: SetTerm | null;
};

function dayKey(t: number, timeZone: string): string {
  return new Date(t).toLocaleDateString("en-CA", { timeZone });
}

// Cron radi na svaki minut
function ceilToMinute(t: number): number {
  return Math.ceil(t / MINUTE) * MINUTE;
}

function nextMidnight(t: number, timeZone: string): number {
  // Od početka dana pa 36 sati: dan sa pomeranjem sata traje 23 ili 25 sati
  const today = startOfZonedDay(new Date(t), timeZone).getTime();
  return startOfZonedDay(new Date(today + 36 * 3_600_000), timeZone).getTime();
}

export async function forecastCampaign(
  supabase: Client,
  campaign: CampaignRow,
  count = 5,
): Promise<CampaignForecast> {
  if (campaign.status === "draft") {
    return { items: [], note: "Kampanja još nije pokrenuta." };
  }
  if (campaign.status === "paused") {
    return { items: [], note: "Kampanja je pauzirana." };
  }
  if (campaign.status === "completed") {
    return { items: [], note: "Kampanja je završena." };
  }
  if (campaign.send_days.length === 0) {
    return { items: [], note: "Nije izabran nijedan dan za slanje." };
  }

  const now = Date.now();
  const accountDayStart = startOfZonedDay(new Date(now), ACCOUNT_LIMIT_TZ);
  const campaignDayStart = startOfZonedDay(new Date(now), campaign.timezone);
  const localToday = zonedIsoDay(new Date(now), campaign.timezone);
  const noTerm = `send_from.is.null,send_until.lt.${localToday}`;

  const leadQuery = () =>
    supabase
      .from("campaign_leads")
      .select(
        "id, email, next_step, next_send_at, account_id, send_from, send_until, send_any_day, contacts!inner(first_name, last_name)",
      )
      .eq("campaign_id", campaign.id)
      .eq("status", "active")
      // Leadu čiji je kontakt u korpi engine ne šalje
      .is("contacts.deleted_at", null);

  // Svi upiti idu istim kruženjem do baze
  const [
    { data: steps },
    { data: links },
    accountSent,
    campaignSent,
    { data: planned },
    { data: followUps },
    { data: fresh },
  ] = await Promise.all([
    supabase
      .from("campaign_steps")
      .select("position")
      .eq("campaign_id", campaign.id),
    supabase
      .from("campaign_accounts")
      .select("email_accounts(*)")
      .eq("campaign_id", campaign.id),
    // Današnje slanje svih naloga; koji su u ovoj kampanji se još ne zna, a
    // broje se samo oni (sentPerAccount niže)
    fetchAll((from, to) =>
      supabase
        .from("emails")
        .select("account_id")
        .not("account_id", "is", null)
        .in("status", ["sent", "sending"])
        .gte("created_at", accountDayStart.toISOString())
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("emails")
        .select("campaign_step")
        .eq("campaign_id", campaign.id)
        .in("status", ["sent", "sending"])
        .gte("created_at", campaignDayStart.toISOString())
        .order("id")
        .range(from, to),
    ),
    leadQuery()
      .gte("send_until", localToday)
      .order("next_send_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(LEADS_TO_LOAD),
    leadQuery()
      .or(noTerm)
      .gt("next_step", 1)
      .order("next_send_at", { ascending: true })
      .limit(LEADS_TO_LOAD),
    leadQuery()
      .or(noTerm)
      .eq("next_step", 1)
      .order("next_send_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(LEADS_TO_LOAD),
  ]);

  const rows = (links ?? [])
    .map((l) => l.email_accounts as EmailAccountRow | null)
    .filter((a): a is EmailAccountRow => !!a);
  if (rows.length === 0) {
    return { items: [], note: "Kampanja nema nijedan nalog za slanje." };
  }
  if (!rows.some((a) => a.status === "active")) {
    return {
      items: [],
      note: "Nijedan nalog kampanje nije aktivan (pauziran ili prekinut).",
    };
  }

  const positions = new Set((steps ?? []).map((s) => s.position));
  const toSim = (lead: NonNullable<typeof fresh>[number]): SimLead => {
    const contact = lead.contacts as {
      first_name: string | null;
      last_name: string | null;
    } | null;
    const name = [contact?.first_name, contact?.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();
    return {
      id: lead.id,
      email: lead.email,
      name: name || null,
      step: lead.next_step,
      dueAt: new Date(lead.next_send_at).getTime(),
      accountId: lead.account_id,
      term: hasTerm(lead, localToday) ? lead : null,
    };
  };
  // Lead čiji korak više ne postoji engine samo zatvara, ne šalje mu
  const pending = [...(planned ?? []), ...(followUps ?? []), ...(fresh ?? [])]
    .map(toSim)
    .filter((l) => positions.has(l.step));

  if (pending.length === 0) {
    return { items: [], note: "Nema leadova koji čekaju slanje." };
  }

  const sentPerAccount = new Map<number, number>();
  for (const row of accountSent) {
    if (row.account_id === null) continue;
    sentPerAccount.set(
      row.account_id,
      (sentPerAccount.get(row.account_id) ?? 0) + 1,
    );
  }

  const today = dayKey(now, ACCOUNT_LIMIT_TZ);
  const pool = new Map<number, SimAccount>(
    rows.map((row) => [
      row.id,
      {
        row,
        availableAt: new Date(row.next_available_at).getTime(),
        sentToday: sentPerAccount.get(row.id) ?? 0,
        day: today,
      },
    ]),
  );
  const active = [...pool.values()].filter((a) => a.row.status === "active");

  let campaignDay = dayKey(now, campaign.timezone);
  let campaignSentToday = campaignSent.length;
  let newSentToday = campaignSent.filter((e) => e.campaign_step === 1).length;

  const limitAt = (account: SimAccount, t: number) =>
    effectiveDailyLimit(account.row, new Date(t));
  const usable = (account: SimAccount, t: number) =>
    account.row.status === "active" &&
    account.availableAt <= t &&
    account.sentToday < limitAt(account, t);

  // Ravnomerna rotacija: nalog sa najmanjim udelom iskorišćenog limita
  const pickAccount = (t: number): SimAccount | null => {
    let best: SimAccount | null = null;
    let bestLoad = Infinity;
    for (const account of active) {
      if (!usable(account, t)) continue;
      const load = account.sentToday / limitAt(account, t);
      if (load < bestLoad) {
        best = account;
        bestLoad = load;
      }
    }
    return best;
  };

  const items: ForecastItem[] = [];
  const done = new Set<number>();
  const horizon = now + HORIZON_DAYS * 86_400_000;
  let t = ceilToMinute(now);

  for (
    let iteration = 0;
    iteration < MAX_ITERATIONS && items.length < count && t <= horizon;
    iteration += 1
  ) {
    const waiting = pending.filter((l) => !done.has(l.id));
    const localDay = zonedIsoDay(new Date(t), campaign.timezone);
    const regular = isInSendWindow(campaign, new Date(t));
    // Termin koji je istekao više ne važi, pa lead ide po rasporedu
    const plannedDue = isInSendHours(campaign, new Date(t))
      ? waiting
          .filter(
            (l) =>
              l.term && l.dueAt <= t && termAllows(campaign, l.term, localDay),
          )
          .sort(
            (a, b) =>
              a.term!.send_until.localeCompare(b.term!.send_until) ||
              a.dueAt - b.dueAt ||
              a.id - b.id,
          )
      : [];
    if (!regular && plannedDue.length === 0) {
      const opens = [nextWindowStart(campaign, new Date(t))?.getTime()];
      if (waiting.some((l) => l.term?.send_any_day)) {
        // Termin može da padne i na dan kada kampanja ne šalje
        opens.push(
          isInSendHours(campaign, new Date(t))
            ? nextMidnight(t, campaign.timezone)
            : nextWindowStart(
                { ...campaign, send_days: [1, 2, 3, 4, 5, 6, 7] },
                new Date(t),
              )?.getTime(),
        );
      }
      const next = opens.filter((at): at is number => at !== undefined);
      if (next.length === 0) break;
      t = ceilToMinute(Math.min(...next));
      continue;
    }

    // Novi dan: limiti kampanje (njena zona) i naloga (Beograd) kreću od nule
    const day = dayKey(t, campaign.timezone);
    if (day !== campaignDay) {
      campaignDay = day;
      campaignSentToday = 0;
      newSentToday = 0;
    }
    const accountDay = dayKey(t, ACCOUNT_LIMIT_TZ);
    for (const account of active) {
      if (account.day !== accountDay) {
        account.day = accountDay;
        account.sentToday = 0;
      }
    }

    const newAllowed =
      campaign.new_leads_daily_limit === null ||
      newSentToday < campaign.new_leads_daily_limit;

    let sent = false;
    if (campaignSentToday < campaign.daily_limit) {
      const due = regular
        ? waiting.filter(
            (l) => l.dueAt <= t && (!l.term || l.term.send_until < localDay),
          )
        : [];
      const candidates = [
        ...plannedDue,
        ...due.filter((l) => l.step > 1),
        ...(newAllowed ? due.filter((l) => l.step === 1) : []),
      ];

      for (const lead of candidates) {
        // Follow up ide sa naloga koji je poslao prvi mejl, dok god je taj
        // nalog u kampanji i aktivan
        const sticky =
          lead.accountId !== null ? pool.get(lead.accountId) : undefined;
        const account =
          sticky && sticky.row.status === "active"
            ? usable(sticky, t)
              ? sticky
              : null
            : pickAccount(t);
        if (!account) continue;

        items.push({
          at: new Date(t).toISOString(),
          leadId: lead.id,
          email: lead.email,
          name: lead.name,
          step: lead.step,
          accountEmail: account.row.email,
        });
        done.add(lead.id);
        account.sentToday += 1;
        const min = account.row.min_interval_minutes;
        const max = maxIntervalOf(account.row);
        account.availableAt = t + ((min + max) / 2) * MINUTE;
        campaignSentToday += 1;
        if (lead.step === 1) newSentToday += 1;
        sent = true;
        break;
      }
    }
    if (sent) continue;

    // Ništa ne može sada — skok na prvi sledeći događaj: nalog se oslobađa,
    // lead dospeva ili počinje novi dan (novi limiti)
    const events = [
      nextMidnight(t, campaign.timezone),
      nextMidnight(t, ACCOUNT_LIMIT_TZ),
      ...active.map((a) => a.availableAt),
      ...waiting.map((l) => l.dueAt),
    ].filter((e) => e > t);
    if (events.length === 0) break;
    t = ceilToMinute(Math.min(...events));
  }

  let note: string | null = null;
  if (items.length === 0) {
    const first = Math.min(...pending.map((l) => l.dueAt));
    note =
      first > horizon
        ? `Prvi sledeći mejl je tek ${formatIsoDay(zonedIsoDay(new Date(first), campaign.timezone))}`
        : `U narednih ${HORIZON_DAYS} dana nijedan mejl ne može da krene (proveri limite naloga i kampanje).`;
  }

  return { items, note };
}
