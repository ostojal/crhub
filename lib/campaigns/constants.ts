// Konstante kampanja — dele ih klijent i server, pa ovde ne sme "server-only".

import type {
  CommunicationStatus,
  CampaignStatus,
  InboxKind,
  InboxLabel,
  LeadStatus,
} from "@/lib/database.types";

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: "Nacrt",
  active: "Aktivna",
  paused: "Pauzirana",
  completed: "Završena",
};

export const LEAD_STATUSES: LeadStatus[] = [
  "active",
  "paused",
  "completed",
  "replied",
  "bounced",
  "unsubscribed",
  "error",
];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  active: "U toku",
  paused: "Pauziran",
  completed: "Niz završen",
  replied: "Odgovorio",
  bounced: "Neisporučivo",
  unsubscribed: "Odjavljen",
  error: "Greška",
};

export const INBOX_LABELS: InboxLabel[] = [
  "interested",
  "meeting",
  "later",
  "not_interested",
  "wrong_person",
  "out_of_office",
];

export const INBOX_LABEL_LABELS: Record<InboxLabel, string> = {
  interested: "Zainteresovan",
  meeting: "Sastanak zakazan",
  later: "Javiti se kasnije",
  not_interested: "Nije zainteresovan",
  wrong_person: "Pogrešna osoba",
  out_of_office: "Van kancelarije",
};

export const INBOX_KIND_LABELS: Record<InboxKind, string> = {
  reply: "Odgovor",
  auto_reply: "Automatski odgovor",
  bounce: "Neisporučeno",
};

export const WEEKDAY_LABELS: Record<number, string> = {
  1: "Pon",
  2: "Uto",
  3: "Sre",
  4: "Čet",
  5: "Pet",
  6: "Sub",
  7: "Ned",
};

export const CAMPAIGN_TIMEZONES = [
  "Europe/Belgrade",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Athens",
  "Europe/Istanbul",
  "Europe/Moscow",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Singapore",
  "Australia/Sydney",
  "UTC",
] as const;

// --- Ograničenja (ista kao check ograničenja u db/campaigns.sql) ---

export const MAX_STEPS = 10;
export const MAX_VARIANTS = 5;
export const MAX_DELAY_DAYS = 365;
export const MAX_ACCOUNT_DAILY_LIMIT = 2000;
export const MAX_CAMPAIGN_DAILY_LIMIT = 10000;
export const MAX_INTERVAL_MINUTES = 240;
export const MAX_IMPORT_ROWS = 5000;
export const MAX_SUBJECT_CHARS = 300;
export const MAX_STEP_BODY_CHARS = 200_000;

// Nov nalog ne treba odmah da šalje punim kapacitetom: kreće od ramp_start
// mejlova dnevno i svakog dana dobija još ramp_step, dok ne stigne do
// sopstvenog dnevnog limita. Ovo su podrazumevane vrednosti za nalog.
export const RAMP_START = 5;
export const RAMP_STEP = 3;

export const DEFAULT_ACCOUNT_DAILY_LIMIT = 30;
export const DEFAULT_INTERVAL_MINUTES = 5;
export const DEFAULT_MAX_INTERVAL_MINUTES = 10;

// Gornja granica razmaka kad nalog nema podešenu (stariji zapisi)
export function maxIntervalOf(account: {
  min_interval_minutes: number;
  max_interval_minutes: number | null;
}): number {
  return Math.max(
    account.min_interval_minutes,
    account.max_interval_minutes ??
      Math.ceil(account.min_interval_minutes * 1.5),
  );
}

// Gotova podešavanja za česte provajdere. Gmail/Google Workspace i Outlook
// traže "app password" (lozinku za aplikaciju) kad je uključena dvostepena
// prijava.
export type SmtpPreset = {
  id: string;
  label: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  hint?: string;
};

export const SMTP_PRESETS: SmtpPreset[] = [
  {
    id: "gmail",
    label: "Gmail / Google Workspace (app password)",
    smtpHost: "smtp.gmail.com",
    smtpPort: 465,
    smtpSecure: true,
    imapHost: "imap.gmail.com",
    imapPort: 993,
    imapSecure: true,
    hint: "Uključi dvostepenu prijavu i napravi lozinku za aplikaciju na myaccount.google.com/apppasswords.",
  },
  {
    id: "outlook",
    label: "Outlook / Microsoft 365",
    smtpHost: "smtp.office365.com",
    smtpPort: 587,
    smtpSecure: false,
    imapHost: "outlook.office365.com",
    imapPort: 993,
    imapSecure: true,
    hint: "Administrator Microsoft 365 mora da dozvoli SMTP AUTH za ovo sanduče.",
  },
  {
    id: "zoho",
    label: "Zoho Mail",
    smtpHost: "smtp.zoho.eu",
    smtpPort: 465,
    smtpSecure: true,
    imapHost: "imap.zoho.eu",
    imapPort: 993,
    imapSecure: true,
  },
  {
    id: "yahoo",
    label: "Yahoo Mail (app password)",
    smtpHost: "smtp.mail.yahoo.com",
    smtpPort: 465,
    smtpSecure: true,
    imapHost: "imap.mail.yahoo.com",
    imapPort: 993,
    imapSecure: true,
  },
  {
    id: "custom",
    label: "Drugi provajder / sopstveni server (cPanel, Plesk…)",
    smtpHost: "",
    smtpPort: 465,
    smtpSecure: true,
    imapHost: "",
    imapPort: 993,
    imapSecure: true,
    hint: "Podatke za SMTP i IMAP daje hosting provajder (obično mail.tvojdomen.rs).",
  },
];

export function formatWindowMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(minutes === 1440 ? 24 : h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function parseWindowTime(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 24 || m > 59 || (h === 24 && m > 0)) return null;
  return h * 60 + m;
}

// Statusi kontakta u CRM-u posle kojih kampanja više ne piše tom kontaktu
// (neko iz tima je ručno upisao ishod, npr. posle poziva)
export const CLOSED_CONTACT_STATUSES: ReadonlySet<CommunicationStatus> =
  new Set<CommunicationStatus>([
    "Dobijen odgovor",
    "Na čekanju",
    "Prihvaćeno",
    "Odbijeno",
  ]);
