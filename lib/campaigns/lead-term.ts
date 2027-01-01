import { addDaysToIso, formatIsoDay } from "@/lib/dates";
import {
  nextWindowStart,
  zonedIsoDay,
  zonedParts,
  zonedTimeToUtc,
  type SendWindow,
} from "./time";

// Termin slanja po leadu: sledeći mejl ide baš tog datuma (ili u rasponu
// datuma), ispred rasporeda kampanje. Važi za jedan mejl; kad ode, ostatak niza
// nastavlja uobičajeno. Ako do kraja termina ne ode (limiti, pauza), lead se
// vraća na raspored kampanje. Datumi su dani u zoni kampanje, "2027-01-15".
// Deli ga klijent i server, pa ovde ne sme "server-only".

export type LeadTerm = {
  send_from: string | null;
  send_until: string | null;
  // I danima kada kampanja inače ne šalje
  send_any_day: boolean;
};

export type SetTerm = {
  send_from: string;
  send_until: string;
  send_any_day: boolean;
};

export const NO_TERM = {
  send_from: null,
  send_until: null,
  send_any_day: false,
} as const;

const MAX_DAYS_AHEAD = 366;

// Termin koji traje ili tek dolazi. Posle poslednjeg dana više ne važi.
export function hasTerm<T extends LeadTerm>(
  lead: T,
  today: string,
): lead is T & SetTerm {
  return !!lead.send_from && !!lead.send_until && lead.send_until >= today;
}

function isoWeekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
}

// Da li lead sa terminom sme da dobije mejl tog dana
export function termAllows(
  window: SendWindow,
  term: SetTerm,
  day: string,
): boolean {
  return (
    day >= term.send_from &&
    day <= term.send_until &&
    (term.send_any_day || window.send_days.includes(isoWeekday(day)))
  );
}

// Dani termina u kojima mejl još može da ode. Današnji ispada kad je prozor za
// slanje već zatvoren.
export function termDays(
  window: SendWindow,
  term: SetTerm,
  now = new Date(),
): string[] {
  const local = zonedParts(now, window.timezone);
  const today = zonedIsoDay(now, window.timezone);
  const closed = local.hour * 60 + local.minute >= window.window_end;
  const first = closed ? addDaysToIso(today, 1) : today;

  const days: string[] = [];
  let day = term.send_from > first ? term.send_from : first;
  for (; day <= term.send_until; day = addDaysToIso(day, 1)) {
    if (termAllows(window, term, day)) days.push(day);
  }
  return days;
}

function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  // 31. februar
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function parseTerm(
  window: SendWindow,
  input: { from: string; until: string; anyDay: boolean },
  now = new Date(),
): { ok: true; term: SetTerm; days: string[] } | { ok: false; error: string } {
  const { from, until } = input;
  if (!isIsoDay(from) || !isIsoDay(until)) {
    return { ok: false, error: "Izaberi datum slanja." };
  }
  if (until < from) {
    return { ok: false, error: "Kraj raspona je pre početka." };
  }
  const today = zonedIsoDay(now, window.timezone);
  if (from < today) {
    return { ok: false, error: "Izaberi današnji ili neki budući datum." };
  }
  if (until > addDaysToIso(today, MAX_DAYS_AHEAD)) {
    return { ok: false, error: "Datum može biti najviše godinu dana unapred." };
  }

  const term: SetTerm = {
    send_from: from,
    send_until: until,
    // Jedan izabran datum se poštuje i kad kampanja tog dana ne šalje
    send_any_day: from === until || input.anyDay === true,
  };
  const days = termDays(window, term, now);
  if (days.length === 0) {
    return {
      ok: false,
      error:
        until === today
          ? "Slanje je za danas završeno. Izaberi neki naredni datum."
          : "U tom rasponu nema nijednog dana kada kampanja šalje. Uključi slanje i ostalim danima ili izaberi drugi raspon.",
    };
  }
  return { ok: true, term, days };
}

// Ravnomerno kroz dane termina, da raspon ne ode sav prvog dana
export function spreadOverDays(days: string[], index: number, total: number) {
  return days[Math.floor((index * days.length) / total)];
}

export function zonedDayTime(
  day: string,
  minutes: number,
  timeZone: string,
): Date {
  const [year, month, date] = day.split("-").map(Number);
  return zonedTimeToUtc(year, month, date, minutes, timeZone);
}

// Kada sledeći mejl leadu najranije može da ode, po terminu ili po rasporedu
export function earliestLeadSend(
  window: SendWindow,
  lead: LeadTerm & { next_send_at: string },
  now = new Date(),
): Date {
  const from = new Date(
    Math.max(new Date(lead.next_send_at).getTime(), now.getTime()),
  );
  if (hasTerm(lead, zonedIsoDay(from, window.timezone))) {
    const [day] = termDays(window, lead, from);
    if (day) {
      const opens = zonedDayTime(day, window.window_start, window.timezone);
      return opens > from ? opens : from;
    }
    // Termin je potrošen, a mejl nije otišao: ide po rasporedu
    const after = zonedDayTime(
      addDaysToIso(lead.send_until, 1),
      0,
      window.timezone,
    );
    return nextWindowStart(window, after) ?? after;
  }
  return nextWindowStart(window, from) ?? from;
}

// Dan kada kampanja ne šalje; tada idu samo leadovi čiji termin to dozvoljava
export function isOffDay(window: SendWindow, now = new Date()): boolean {
  return !window.send_days.includes(zonedParts(now, window.timezone).weekday);
}

// "15.01.2027." ili "15.01. – 20.01.2027."
export function termLabel(term: SetTerm): string {
  const { send_from: from, send_until: until } = term;
  if (from === until) return formatIsoDay(from);
  const start = formatIsoDay(from);
  return `${from.slice(0, 4) === until.slice(0, 4) ? start.slice(0, 6) : start} – ${formatIsoDay(until)}`;
}
