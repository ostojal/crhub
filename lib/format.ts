export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Pozivni brojevi iz regiona, svi sa tri cifre — samo za njih znamo kako se
// broj deli na grupe
const REGIONAL_CODE = /^\+38[1-9]/;

// Broj u međunarodnom obliku, bez razmaka ("+381641234567"), ili null kad u
// polju nije jedan broj (npr. "011/123-456, 064/222-333" ili "lok. 12")
function normalizePhone(value: string): string | null {
  if (/[,;]|\p{L}/u.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 15) return null;
  if (value.trim().startsWith("+")) return `+${digits}`;
  // "00381…" je isto što i "+381…"
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.startsWith("0")) return `+381${digits.slice(1)}`;
  if (digits.startsWith("381") && digits.length >= 11) return `+${digits}`;
  return digits;
}

export function formatPhoneNumber(phoneNumber?: string | null): string | null {
  const raw = phoneNumber?.trim();
  if (!raw) return null;

  // Ono što ne umemo da pročitamo prikazuje se kako je upisano
  const phone = normalizePhone(raw);
  if (!phone) return raw;
  if (!REGIONAL_CODE.test(phone)) return phone.startsWith("+") ? raw : phone;

  return [
    phone.slice(0, 4),
    phone.slice(4, 6),
    phone.slice(6, 9),
    phone.slice(9),
  ]
    .filter(Boolean)
    .join(" ");
}

// Link za poziv sa telefona, ili null kad broj nije jednoznačan
export function phoneHref(phoneNumber?: string | null): string | null {
  const phone = phoneNumber ? normalizePhone(phoneNumber) : null;
  return phone ? `tel:${phone}` : null;
}
