import "server-only";

import type { Database, EmailAccountRow } from "@/lib/database.types";
import { decryptSecret } from "@/lib/email/crypto";
import {
  GMAIL_READONLY_SCOPE,
  GoogleAuthError,
  getThreadHeaders,
  mintAccessToken,
  sendGmailMessage,
} from "@/lib/email/google";
import { appendToSent, verifyImap, type ImapConfig } from "@/lib/email/imap";
import { buildMimeMessage, type MimeMessage } from "@/lib/email/mime";
import {
  sendSmtpRaw,
  verifySmtp,
  type ProviderSendResult,
  type SmtpConfig,
} from "@/lib/email/smtp";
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
  await supabase
    .from("email_accounts")
    .update({
      status: "broken",
      last_error: error.slice(0, 500),
      updated_at: new Date().toISOString(),
    })
    .eq("id", accountId);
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

  const result = await sendGmailMessage(
    accessToken,
    mime,
    message.gmailThreadId ?? null,
  );

  if (!result.ok) {
    const kind =
      result.status === 401 || result.status === 403
        ? "auth"
        : result.status === 429 || result.status >= 500
          ? "temporary"
          : /invalid to header|recipient address/i.test(result.error)
            ? "recipient"
            : "other";
    return { ok: false, kind, error: result.error };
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
