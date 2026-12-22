// Prikaz datuma. Server radi u UTC-u, a pretraživač u zoni korisnika — bez
// fiksne zone isti trenutak bi se na serveru i u pretraživaču ispisao
// različito (React greška pri učitavanju, pogrešan dan oko ponoći).
// Deli ga klijent i server, pa ovde ne sme "server-only".

export const APP_TZ = "Europe/Belgrade";

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function parts(value: Date | string | number): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(new Date(value))) {
    result[part.type] = part.value;
  }
  return result;
}

// "31.12.2026."
export function formatDate(value: Date | string | number): string {
  const p = parts(value);
  return `${p.day}.${p.month}.${p.year}.`;
}

// "31.12.2026. 09:05"
export function formatDateTime(value: Date | string | number): string {
  const p = parts(value);
  return `${p.day}.${p.month}.${p.year}. ${p.hour}:${p.minute}`;
}

// "09:05"
export function formatTime(value: Date | string | number): string {
  const p = parts(value);
  return `${p.hour}:${p.minute}`;
}

// Kalendarski dan u Beogradu, "2026-12-31" — za poređenje i <input type=date>
export function isoDay(value: Date | string | number = new Date()): string {
  const p = parts(value);
  return `${p.year}-${p.month}-${p.day}`;
}

// "2026-12-31" → "31.12.2026." (datum bez vremena, pa nema ni zone)
export function formatIsoDay(day: string): string {
  const [year, month, date] = day.split("-");
  return `${date}.${month}.${year}.`;
}

export function addDaysToIso(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

// Oblik imenice uz broj: 1 minut, 2 minuta, 5 minuta, 21 minut
export function plural(
  count: number,
  one: string,
  few: string,
  many: string,
): string {
  const n = Math.abs(count);
  if (n % 10 === 1 && n % 100 !== 11) return one;
  if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) return few;
  return many;
}

// "pre 5 minuta" / "za 3 dana"
export function formatRelative(
  value: Date | string | number,
  now: Date | number = Date.now(),
): string {
  const diff = new Date(value).getTime() - new Date(now).getTime();
  const seconds = Math.abs(diff) / 1000;
  const past = diff <= 0;

  const amount = (): string => {
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) {
      return `${minutes} ${plural(minutes, "minut", "minuta", "minuta")}`;
    }
    const hours = Math.round(seconds / 3600);
    if (hours < 24) return `${hours} ${plural(hours, "sat", "sata", "sati")}`;
    const days = Math.round(seconds / 86_400);
    if (days < 30) return `${days} ${plural(days, "dan", "dana", "dana")}`;
    const months = Math.round(days / 30.44);
    if (months < 12) {
      return `${months} ${plural(months, "mesec", "meseca", "meseci")}`;
    }
    const years = Math.round(days / 365.25);
    return `${years} ${plural(years, "godinu", "godine", "godina")}`;
  };

  if (seconds < 45) return past ? "upravo sada" : "za manje od minut";
  return past ? `pre ${amount()}` : `za ${amount()}`;
}
