import "server-only";

import type { Database, LeadStatus } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { nextWindowStart, zonedParts, zonedTimeToUtc } from "./time";

type Client = SupabaseClient<Database>;

// Stanje sledećeg follow up-a za lead kampanje, za ručno zakazivanje iz
// inboxa (npr. posle „van kancelarije” — pošalji tek kad se osoba vrati)
export type LeadFollowUp = {
  leadId: number;
  campaignId: number;
  status: LeadStatus;
  nextStep: number;
  totalSteps: number;
  // Kada sledeći korak najranije ide, "dd.MM.yyyy. HH:mm" u zoni kampanje
  // (null = ništa nije zakazano)
  nextSendAt: string | null;
  campaignActive: boolean;
  timezone: string;
  // Najraniji datum koji može da se izabere (danas u zoni kampanje)
  minDate: string;
  canSchedule: boolean;
  // Zašto zakazivanje nije moguće, ili napomena uz njega
  note: string | null;
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

// "dd.MM.yyyy. HH:mm" u vremenskoj zoni kampanje
export function formatInZone(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone);
  return `${pad(p.day)}.${pad(p.month)}.${p.year}. ${pad(p.hour)}:${pad(p.minute)}`;
}

function isoDateInZone(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

// Prvi trenutak u prozoru za slanje, ne pre `at` (ni pre sadašnjeg trenutka)
function earliestSend(
  window: Parameters<typeof nextWindowStart>[0],
  at: Date,
): Date {
  const from = new Date(Math.max(at.getTime(), Date.now()));
  return nextWindowStart(window, from) ?? from;
}

export async function loadLeadFollowUp(
  supabase: Client,
  leadId: number,
): Promise<LeadFollowUp | null> {
  const { data: lead } = await supabase
    .from("campaign_leads")
    .select("id, campaign_id, status, next_step, next_send_at")
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return null;

  const [{ data: campaign }, { count }] = await Promise.all([
    supabase
      .from("campaigns")
      .select("status, timezone, send_days, window_start, window_end")
      .eq("id", lead.campaign_id)
      .maybeSingle(),
    supabase
      .from("campaign_steps")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", lead.campaign_id),
  ]);
  if (!campaign) return null;

  const totalSteps = count ?? 0;
  const stepsLeft = lead.next_step <= totalSteps;
  const campaignActive = campaign.status === "active";

  // Zaustavljen ("Niz završen" zbog automatskog odgovora), pauziran ili u
  // grešci lead se zakazivanjem ponovo pokreće; onaj koji je odgovorio,
  // odjavio se ili je neisporučiv — ne
  let note: string | null = null;
  let canSchedule = stepsLeft;
  if (lead.status === "replied") {
    canSchedule = false;
    note = "Lead je odgovorio, pa je niz zaustavljen.";
  } else if (lead.status === "bounced" || lead.status === "unsubscribed") {
    canSchedule = false;
    note =
      lead.status === "bounced"
        ? "Adresa je neisporučiva."
        : "Kontakt se odjavio.";
  } else if (!stepsLeft) {
    note = "Svi koraci niza su već poslati.";
  } else if (lead.status !== "active") {
    note =
      lead.status === "paused"
        ? "Lead je pauziran — zakazivanjem se ponovo uključuje."
        : "Niz je zaustavljen — zakazivanjem se nastavlja od sledećeg koraka.";
  } else if (!campaignActive) {
    note = "Kampanja nije pokrenuta — follow up ide tek kad je pokreneš.";
  }

  return {
    leadId: lead.id,
    campaignId: lead.campaign_id,
    status: lead.status,
    nextStep: lead.next_step,
    totalSteps,
    nextSendAt:
      lead.status === "active" && stepsLeft
        ? formatInZone(
            earliestSend(campaign, new Date(lead.next_send_at)),
            campaign.timezone,
          )
        : null,
    campaignActive,
    timezone: campaign.timezone,
    minDate: isoDateInZone(new Date(), campaign.timezone),
    canSchedule,
    note,
  };
}

// Lead kreće ponovo od izabranog datuma: prvi trenutak tog dana kada se
// otvara prozor za slanje kampanje (ako taj dan nije dan za slanje, ide
// prvog sledećeg). Vraća kada će follow up najranije otići.
export async function scheduleLeadFollowUp(
  supabase: Client,
  leadId: number,
  date: string,
): Promise<{ ok: true; sendAt: string } | { ok: false; error: string }> {
  const info = await loadLeadFollowUp(supabase, leadId);
  if (!info) return { ok: false, error: "Lead više ne postoji." };
  if (!info.canSchedule) {
    return { ok: false, error: info.note ?? "Follow up ne može da se zakaže." };
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match || date < info.minDate) {
    return { ok: false, error: "Izaberi današnji ili neki budući datum." };
  }
  const [year, month, day] = match.slice(1).map(Number);

  const { data: campaign } = await supabase
    .from("campaigns")
    .select("timezone, send_days, window_start, window_end")
    .eq("id", info.campaignId)
    .maybeSingle();
  if (!campaign) return { ok: false, error: "Kampanja više ne postoji." };

  const start = zonedTimeToUtc(
    year,
    month,
    day,
    campaign.window_start,
    campaign.timezone,
  );
  const maxAhead = Date.now() + 366 * 24 * 60 * 60 * 1000;
  if (Number.isNaN(start.getTime()) || start.getTime() > maxAhead) {
    return { ok: false, error: "Datum može biti najviše godinu dana unapred." };
  }

  // Danas, a prozor je već prošao — ide prvog sledećeg dana za slanje
  const at = new Date(Math.max(start.getTime(), Date.now()));

  const { error } = await supabase
    .from("campaign_leads")
    .update({
      status: "active",
      next_send_at: at.toISOString(),
      attempts: 0,
      last_error: null,
    })
    .eq("id", leadId)
    .in("status", ["active", "paused", "completed", "error"]);
  if (error) return { ok: false, error: "Greška pri zakazivanju." };

  return {
    ok: true,
    sendAt: formatInZone(earliestSend(campaign, at), campaign.timezone),
  };
}
