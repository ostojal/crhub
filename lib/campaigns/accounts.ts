import "server-only";

import type { Database, EmailAccountRow } from "@/lib/database.types";
import { formatDateTime, isoDay } from "@/lib/dates";
import { decryptSecret } from "@/lib/email/crypto";
import {
  failedBeforeRequest,
  GMAIL_READONLY_SCOPE,
  GoogleAuthError,
  getThreadHeaders,
  mintAccessToken,
  sendGmailMessage,
  type GmailSendResult,
} from "@/lib/email/google";
import { appendToSent, verifyImap, type ImapConfig } from "@/lib/email/imap";
import { buildMimeMessage, type MimeMessage } from "@/lib/email/mime";
import {
  sendSmtpRaw,
  UNKNOWN_OUTCOME,
  verifySmtp,
  type ProviderSendResult,
  type SmtpConfig,
} from "@/lib/email/smtp";
import { managerIds, notify } from "@/lib/notifications";
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { RAMP_START, RAMP_STEP } from "./constants";

type Client = SupabaseClient<Database>;

export function smtpConfig(account: EmailAccountRow): SmtpConfig | null {
  if (
    !account.smtp_host ||
    !account.smtp_port ||
    !account.smtp_user ||
    !account.smtp_pass_enc
  ) {
    return null;
  }
  return {
    host: account.smtp_host,
    port: account.smtp_port,
    secure: account.smtp_secure ?? account.smtp_port === 465,
    user: account.smtp_user,
    pass: decryptSecret(account.smtp_pass_enc),
  };
}

export function imapConfig(account: EmailAccountRow): ImapConfig | null {
  if (
    !account.imap_host ||
    !account.imap_port ||
    !account.imap_user ||
    !account.imap_pass_enc
  ) {
    return null;
  }
  return {
    host: account.imap_host,
    port: account.imap_port,
    secure: account.imap_secure ?? account.imap_port === 993,
    user: account.imap_user,
    pass: decryptSecret(account.imap_pass_enc),
  };
}

export function canReadInbox(account: EmailAccountRow): boolean {
  if (account.provider === "gmail") {
    return (account.google_scopes ?? "").includes(GMAIL_READONLY_SCOPE);
  }
  return !!account.imap_host && !!account.imap_pass_enc;
}

// Access token živi sat vremena; u okviru jednog cron poziva se ne pravi
// iznova za svaki mejl
const tokenCache = new Map<number, { token: string; expiresAt: number }>();

export async function gmailAccessToken(account: EmailAccountRow) {
  const cached = tokenCache.get(account.id);
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  if (!account.refresh_token_enc) {
    throw new GoogleAuthError("invalid_grant", "Nalog nema Google token.");
  }

  const token = await mintAccessToken(decryptSecret(account.refresh_token_enc));
  tokenCache.set(account.id, {
    token,
    expiresAt: Date.now() + 45 * 60 * 1000,
  });
  return token;
}

export async function markAccountBroken(
  supabase: Client,
  accountId: number,
  error: string,
): Promise<void> {
  tokenCache.delete(accountId);
  const { data } = await supabase
    .from("email_accounts")
    .update({
      status: "broken",
      last_error: error.slice(0, 500),
      updated_at: new Date().toISOString(),
    })
    .eq("id", accountId)
    .neq("status", "broken")
    .select("email, created_by")
    .maybeSingle();

  // Prazno = nalog je već bio obeležen, pa je i javljeno
  if (!data) return;
  await notify(
    supabase,
    [data.created_by, ...(await managerIds(supabase, ["admin"]))],
    {
      kind: "account",
      title: `Nalog ${data.email} je prekinut`,
      body: `Kampanje ne šalju sa njega dok ga ponovo ne povežeš. ${error}`,
      href: "/kampanje/nalozi",
      dedupeKey: `account:${accountId}:${isoDay()}`,
    },
  );
}

const PAUSE = {
  // "Previše zahteva": svaki prerani pokušaj samo produžava ograničenje
  rate: { minutes: 15, max: 12 * 60 },
  // Server ne radi: proverava se češće, da slanje krene čim proradi
  outage: { minutes: 5, max: 60 },
} as const;
// Posle ovoliko uzastopnih pauza javlja se i ljudima
const NOTIFY_AFTER_PAUSES = 4;

// Provajder ograničava slanje ili trenutno ne radi. Veza je ispravna, pa se
// nalog ne gasi, nego pravi pauzu koja se svaki put udvostruči (do gornje
// granice). Ako je Gmail rekao do kada, čeka se bar do tada. Prvi uspešan
// mejl briše brojač. Vraća kraj pauze.
export async function pauseAccount(
  supabase: Client,
  account: Pick<
    EmailAccountRow,
    "id" | "email" | "created_by" | "rate_limit_hits"
  >,
  reason: keyof typeof PAUSE,
  error: string,
  retryAt?: string | null,
): Promise<string> {
  const { minutes: base, max } = PAUSE[reason];
  const minutes = Math.min(
    base * 2 ** Math.min(account.rate_limit_hits, 10),
    max,
  );
  const until = new Date(
    Math.max(
      Date.now() + minutes * 60_000,
      retryAt ? new Date(retryAt).getTime() + 60_000 : 0,
    ),
  ).toISOString();

  const label =
    reason === "rate"
      ? "Provajder privremeno ograničava slanje"
      : "Server naloga trenutno ne radi";
  const hits = account.rate_limit_hits + 1;

  await supabase
    .from("email_accounts")
    .update({
      rate_limit_hits: hits,
      rate_limited_until: until,
      next_available_at: until,
      last_error:
        `${label}, nastavlja se ${formatDateTime(until)} (${error})`.slice(
          0,
          500,
        ),
    })
    .eq("id", account.id);

  if (hits === NOTIFY_AFTER_PAUSES) {
    await notify(
      supabase,
      [account.created_by, ...(await managerIds(supabase, ["admin"]))],
      {
        kind: "account",
        title: `Nalog ${account.email} ne šalje`,
        body: `${label} već ${hits} puta zaredom. Slanje se nastavlja samo, a leadovi čekaju. ${error}`,
        href: "/kampanje/nalozi",
        dedupeKey: `pause:${account.id}:${isoDay()}`,
      },
    );
  }

  return until;
}

function domainOf(email: string): string {
  return email.split("@")[1]?.toLowerCase() || "crhub.local";
}

export function generateMessageId(fromEmail: string): string {
  return `<${randomBytes(12).toString("hex")}.${Date.now().toString(36)}@${domainOf(fromEmail)}>`;
}

export type OutgoingMessage = Omit<
  MimeMessage,
  "from" | "fromName" | "messageId" | "date" | "attachments"
> & {
  // Gmail nit u koju ide follow up (samo za Gmail naloge)
  gmailThreadId?: string | null;
};

export type AccountSendResult = ProviderSendResult;

// Šalje poruku sa naloga za kampanje. Nikad ne baca.
export async function sendFromAccount(
  account: EmailAccountRow,
  message: OutgoingMessage,
): Promise<AccountSendResult> {
  try {
    if (account.provider === "gmail") {
      return await sendViaGmail(account, message);
    }
    return await sendViaSmtp(account, message);
  } catch (error) {
    if (error instanceof GoogleAuthError) {
      return {
        ok: false,
        kind: error.code === "invalid_grant" ? "auth" : "temporary",
        error: error.message,
        outage: true,
      };
    }
    return {
      ok: false,
      kind: "temporary",
      error:
        error instanceof Error
          ? error.message.slice(0, 400)
          : "Greška pri slanju.",
    };
  }
}

async function sendViaGmail(
  account: EmailAccountRow,
  message: OutgoingMessage,
): Promise<AccountSendResult> {
  const accessToken = await gmailAccessToken(account);
  const mime = buildMimeMessage({
    ...message,
    from: account.email,
    fromName: account.from_name,
    attachments: [],
  });

  let result: GmailSendResult;
  try {
    result = await sendGmailMessage(
      accessToken,
      mime,
      message.gmailThreadId ?? null,
    );
  } catch (error) {
    return failedBeforeRequest(error)
      ? {
          ok: false,
          kind: "temporary",
          error: "Gmail trenutno ne odgovara.",
          outage: true,
        }
      : { ok: false, kind: "unknown", error: UNKNOWN_OUTCOME };
  }

  if (!result.ok) {
    // Istekao access token (npr. promenjena lozinka) ne sme da se pamti
    if (result.kind === "auth") tokenCache.delete(account.id);
    return {
      ok: false,
      kind: result.kind,
      error: result.error,
      retryAt: result.retryAt,
      outage: result.kind === "temporary",
    };
  }

  // Gmail menja Message-ID svojim; pravi se čita da bi se odgovor kasnije
  // prepoznao i po In-Reply-To zaglavlju
  const headers = await getThreadHeaders(accessToken, result.messageId);

  return {
    ok: true,
    messageId: headers?.messageId ?? null,
    threadId: result.threadId ?? headers?.threadId ?? null,
    providerMessageId: result.messageId,
  };
}

async function sendViaSmtp(
  account: EmailAccountRow,
  message: OutgoingMessage,
): Promise<AccountSendResult> {
  const config = smtpConfig(account);
  if (!config) {
    return { ok: false, kind: "auth", error: "SMTP podaci nisu potpuni." };
  }

  const messageId = generateMessageId(account.email);
  const mime = buildMimeMessage({
    ...message,
    from: account.email,
    fromName: account.from_name,
    messageId,
    date: new Date(),
    attachments: [],
  });

  const result = await sendSmtpRaw(
    config,
    { from: account.email, to: [message.to, ...message.cc, ...message.bcc] },
    mime,
    messageId,
  );

  // Kopija u "Poslato", da nit bude potpuna i u sopstvenom sandučetu
  const imap = imapConfig(account);
  if (result.ok && imap && !SMTP_SAVES_SENT.test(config.host)) {
    await appendToSent(imap, mime);
  }

  return result;
}

// Ovi serveri sami čuvaju poslato u "Poslato" — kopija bi bila duplikat
const SMTP_SAVES_SENT =
  /(^|\.)(smtp\.gmail\.com|smtp\.googlemail\.com|smtp\.office365\.com|smtp-mail\.outlook\.com)$/i;

export type AccountTestResult = {
  sending: { ok: boolean; error?: string };
  reading: { ok: boolean; error?: string } | null;
};

// Provera veze: prijava na SMTP i IMAP (ili Gmail), bez slanja ičega
export async function testAccount(
  account: EmailAccountRow,
): Promise<AccountTestResult> {
  if (account.provider === "gmail") {
    try {
      tokenCache.delete(account.id);
      await gmailAccessToken(account);
      return {
        sending: { ok: true },
        reading: canReadInbox(account)
          ? { ok: true }
          : {
              ok: false,
              error:
                "Nalog nije odobrio čitanje sandučeta — poveži ga ponovo da bi aplikacija videla odgovore.",
            },
      };
    } catch (error) {
      return {
        sending: {
          ok: false,
          error: error instanceof Error ? error.message : "Neuspešna prijava.",
        },
        reading: null,
      };
    }
  }

  const smtp = smtpConfig(account);
  const imap = imapConfig(account);

  const [sending, reading] = await Promise.all([
    smtp
      ? verifySmtp(smtp)
      : Promise.resolve({ ok: false as const, error: "SMTP nije podešen." }),
    imap ? verifyImap(imap) : Promise.resolve(null),
  ]);

  return { sending, reading };
}

// Dnevni limit naloga, uz postepeno podizanje za nove naloge
export function effectiveDailyLimit(
  account: Pick<
    EmailAccountRow,
    | "daily_limit"
    | "ramp_up"
    | "ramp_start"
    | "ramp_step"
    | "ramp_started_at"
    | "created_at"
  >,
  now = new Date(),
): number {
  if (!account.ramp_up) return account.daily_limit;
  const days = Math.max(
    0,
    Math.floor(
      (now.getTime() -
        new Date(account.ramp_started_at ?? account.created_at).getTime()) /
        86_400_000,
    ),
  );
  const start = account.ramp_start ?? RAMP_START;
  const step = account.ramp_step ?? RAMP_STEP;
  return Math.min(account.daily_limit, start + step * days);
}
