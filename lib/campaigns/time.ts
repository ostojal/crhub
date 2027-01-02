// Računanje vremena u vremenskoj zoni kampanje (raspored slanja, dnevni
// limiti). Deli ga klijent i server, pa ovde ne sme "server-only".

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    formatters.set(timeZone, fmt);
  }
  return fmt;
}

const WEEKDAYS: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  // ISO dan u nedelji: 1 = ponedeljak … 7 = nedelja
  weekday: number;
};

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const parts: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(date)) {
    parts[part.type] = part.value;
  }

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAYS[parts.weekday] ?? 1,
  };
}

// Pomeraj zone u milisekundama u datom trenutku (letnje/zimsko računanje)
function offsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

// Trenutak (UTC) koji u datoj zoni odgovara lokalnom datumu i vremenu
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  minutes: number,
  timeZone: string,
): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, 0, minutes));
  const first = new Date(guess.getTime() - offsetMs(guess, timeZone));
  // Druga iteracija ispravlja dane kada se menja računanje vremena
  return new Date(guess.getTime() - offsetMs(first, timeZone));
}

// Lokalna ponoć današnjeg dana u zoni kampanje — od nje se broje dnevni limiti
export function startOfZonedDay(date: Date, timeZone: string): Date {
  const p = zonedParts(date, timeZone);
  return zonedTimeToUtc(p.year, p.month, p.day, 0, timeZone);
}

// Kalendarski dan u datoj zoni, "2026-12-31"
export function zonedIsoDay(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export type SendWindow = {
  timezone: string;
  send_days: number[];
  window_start: number;
  window_end: number;
};

// Samo sati, bez obzira na dan
export function isInSendHours(window: SendWindow, now = new Date()): boolean {
  const p = zonedParts(now, window.timezone);
  const minutes = p.hour * 60 + p.minute;
  return minutes >= window.window_start && minutes < window.window_end;
}

export function isInSendWindow(window: SendWindow, now = new Date()): boolean {
  return (
    window.send_days.includes(zonedParts(now, window.timezone).weekday) &&
    isInSendHours(window, now)
  );
}

// Sledeći trenutak kada se prozor za slanje otvara (za prikaz u aplikaciji)
export function nextWindowStart(
  window: SendWindow,
  now = new Date(),
): Date | null {
  if (window.send_days.length === 0) return null;
  if (isInSendWindow(window, now)) return now;

  const today = zonedParts(now, window.timezone);
  for (let offset = 0; offset <= 7; offset += 1) {
    const base = new Date(
      Date.UTC(today.year, today.month - 1, today.day + offset, 12),
    );
    const weekday = base.getUTCDay() === 0 ? 7 : base.getUTCDay();
    if (!window.send_days.includes(weekday)) continue;

    const start = zonedTimeToUtc(
      base.getUTCFullYear(),
      base.getUTCMonth() + 1,
      base.getUTCDate(),
      window.window_start,
      window.timezone,
    );
    if (start.getTime() > now.getTime()) return start;
  }

  return null;
}

// Kada se otvara sledeći prozor za slanje, za zaglavlje kampanje
export function describeWindow(nextStart: Date, timeZone: string): string {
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
