import "server-only";

import type {
  Database,
  EmailAccountRow,
  InboxKind,
} from "@/lib/database.types";
import { decryptSecret } from "@/lib/email/crypto";
import { GoogleAuthError, mintAccessToken } from "@/lib/email/google";
import {
  getFullMessage,
  getMessageMeta,
  getThreadMeta,
  GmailApiError,
  listRecentMessages,
  parseAddressHeader,
} from "@/lib/email/gmail-read";
import { sanitizeEmailHtml } from "@/lib/email/sanitize";
import { markContactFailed } from "@/lib/email/status";
import { notify } from "@/lib/notifications";
import {
  describeImapError,
  isImapAuthError,
  syncImapInbox,
  type ImapHeaderInfo,
} from "@/lib/email/imap";
import {
  replySnippet,
  splitMessageIds,
  type InboundMessage,
} from "@/lib/email/inbound";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  canReadInbox,
  gmailAccessToken,
  imapConfig,
  markAccountBroken,
} from "./accounts";
import { addToBlocklist } from "./blocklist";
import {
  bounceSeverity,
  type BounceSeverity,
  bouncedMessageIds,
  bouncedRecipients,
  emailsInText,
  isAutoReply,
  isBounce,
} from "./classify";
import { markContactReplied } from "./engine";

type Client = SupabaseClient<Database>;

// Svaki nalog se čita najviše jednom u ovoliko minuta
const SYNC_INTERVAL_MINUTES = 5;
// Odgovor se traži za mejlove poslate u poslednjih toliko dana
const LOOKBACK_DAYS = 90;
// Prvo čitanje novog naloga ne ide dalje od ovoga
const FIRST_SYNC_DAYS = 3;
// Posle dužeg prekida se ne ide dalje od ovoga
const MAX_CATCH_UP_DAYS = 30;

export type SyncResult = {
  accounts: number;
  replies: number;
  bounces: number;
  errors: number;
};

// Poslati mejl kome odgovor može da pripada
type SentEmail = {
  id: number;
  project_id: number;
  contact_id: number | null;
  user_id: number;
  to_email: string;
  subject: string;
  message_id: string | null;
  gmail_thread_id: string | null;
  campaign_id: number | null;
  campaign_lead_id: number | null;
  sent_at: string | null;
};

const SENT_SELECT =
  "id, project_id, contact_id, user_id, to_email, subject, message_id, gmail_thread_id, campaign_id, campaign_lead_id, sent_at";

export class SentIndex {
  byMessageId = new Map<string, SentEmail>();
  byThread = new Map<string, SentEmail>();
  // Najnoviji mejl po adresi primaoca
  byRecipient = new Map<string, SentEmail>();

  constructor(rows: SentEmail[]) {
    // Redovi stižu od najstarijeg ka najnovijem, pa noviji pregaze starije
    for (const row of rows) {
      if (row.message_id) this.byMessageId.set(row.message_id, row);
      if (row.gmail_thread_id) this.byThread.set(row.gmail_thread_id, row);
      this.byRecipient.set(row.to_email.toLowerCase(), row);
    }
  }

  get empty() {
    return this.byRecipient.size === 0;
  }

  byIds(ids: (string | null)[]): SentEmail | null {
    // Najnoviji id u lancu je najbliži odgovoru
    for (const id of [...ids].reverse()) {
      const match = id ? this.byMessageId.get(id) : undefined;
      if (match) return match;
    }
    return null;
  }
}

async function loadSentIndex(
  supabase: Client,
  accountId: number,
): Promise<SentIndex> {
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const data = await fetchAll(
    (from, to) =>
      supabase
        .from("emails")
        .select(SENT_SELECT)
        .eq("account_id", accountId)
        .eq("status", "sent")
        .gte("sent_at", since)
        .order("id", { ascending: true })
        .range(from, to),
    30_000,
  );

  return new SentIndex(data as unknown as SentEmail[]);
}

function isBounceSender(email: string | null): boolean {
  return !!email && /^(mailer-daemon|postmaster|mail-daemon)@/i.test(email);
}

// Brza provera po zaglavljima, pre nego što se skine cela poruka
function looksRelevant(
  index: SentIndex,
  info: {
    fromEmail: string | null;
    inReplyTo: string | null;
    references: string[];
    threadId?: string | null;
  },
): boolean {
  if (isBounceSender(info.fromEmail)) return true;
  if (info.threadId && index.byThread.has(info.threadId)) return true;
  if (index.byIds([info.inReplyTo, ...info.references])) return true;
  return !!info.fromEmail && index.byRecipient.has(info.fromEmail);
}

type Match = {
  email: SentEmail;
  kind: InboxKind;
  bouncedAddress?: string;
  // Samo za kind === "bounce"
  severity?: BounceSeverity;
};

export function matchMessage(
  index: SentIndex,
  message: InboundMessage,
  ownAddress: string,
): Match | null {
  if (message.fromEmail === ownAddress.toLowerCase()) return null;

  const signals = {
    fromEmail: message.fromEmail,
    subject: message.subject,
    headers: message.headers,
    text: message.text,
  };

  if (isBounce(signals)) {
    const severity = bounceSeverity(signals);
    const byId = index.byIds([
      ...bouncedMessageIds(message.text),
      ...message.references,
      message.inReplyTo,
    ]);
    if (byId)
      return {
        email: byId,
        kind: "bounce",
        bouncedAddress: byId.to_email,
        severity,
      };

    const candidates = [
      ...bouncedRecipients(signals),
      ...emailsInText(message.text),
    ];
    for (const address of candidates) {
      const match = index.byRecipient.get(address);
      if (match)
        return {
          email: match,
          kind: "bounce",
          bouncedAddress: address,
          severity,
        };
    }
    return null;
  }

  const kind: InboxKind = isAutoReply(signals) ? "auto_reply" : "reply";

  const byId = index.byIds([...message.references, message.inReplyTo]);
  if (byId) return { email: byId, kind };

  if (message.gmailThreadId) {
    const byThread = index.byThread.get(message.gmailThreadId);
    if (byThread) return { email: byThread, kind };
  }

  const byFrom = index.byRecipient.get(message.fromEmail);
  return byFrom ? { email: byFrom, kind } : null;
}

// Upis primljene poruke i posledice: lead staje, kontakt dobija "Dobijen
// odgovor", neisporučiva adresa ide na listu blokiranih. Vraća false ako je
// poruka već obrađena.
export async function recordInbound(
  supabase: Client,
  owner: { accountId: number | null; userId: number | null; actor: string },
  message: {
    providerId: string;
    gmailThreadId: string | null;
    messageId: string | null;
    inReplyTo: string | null;
    fromEmail: string;
    fromName: string | null;
    toEmail: string | null;
    subject: string | null;
    snippet: string | null;
    text: string | null;
    html: string | null;
    date: Date;
  },
  match: Match,
): Promise<boolean> {
  const email = match.email;
  // "Isporuka kasni": server još pokušava, mejl najčešće ipak stigne. Vidi se
  // u Inboxu kao automatska poruka, ali ne menja ništa — ako na kraju propadne,
  // stiže posebno obaveštenje o tome.
  const delayed = match.kind === "bounce" && match.severity === "delayed";
  const kind: InboxKind = delayed ? "auto_reply" : match.kind;

  const { data: inserted, error } = await supabase
    .from("inbox_messages")
    .insert({
      account_id: owner.accountId,
      user_id: owner.userId,
      project_id: email.project_id,
      campaign_id: email.campaign_id,
      campaign_lead_id: email.campaign_lead_id,
      contact_id: email.contact_id,
      email_id: email.id,
      provider_id: message.providerId,
      gmail_thread_id: message.gmailThreadId,
      message_id: message.messageId,
      in_reply_to: message.inReplyTo,
      from_email: message.fromEmail,
      from_name: message.fromName,
      to_email: message.toEmail,
      subject: message.subject?.slice(0, 500) ?? null,
      snippet: message.snippet,
      body_text: message.text,
      body_html: message.html ? sanitizeEmailHtml(message.html) : null,
      kind,
      label: match.kind === "auto_reply" ? "out_of_office" : null,
      received_at: message.date.toISOString(),
    })
    .select("id")
    .single();

  if (error || !inserted) {
    // 23505: poruka je već upisana u prethodnom krugu
    if (error?.code === "23505") return false;
    // 22xxx/23xxx: sadržaj ove poruke baza ne prihvata, pa ne bi prošla ni u
    // sledećem krugu — preskače se da ne zaustavi celo sanduče
    if (/^2[23]/.test(error?.code ?? "")) {
      console.error(`[inbox] Poruka je preskočena: ${error?.message}`);
      return false;
    }
    // Baza ne radi: krug se prekida, pa poruka stiže u sledećem — nastavak bi
    // je preskočio zauvek
    throw new Error(`Upis poruke nije uspeo: ${error?.message ?? ""}`);
  }

  if (delayed) return true;

  const now = new Date().toISOString();

  if (match.kind === "bounce") {
    await supabase
      .from("emails")
      .update({ bounced_at: now })
      .eq("id", email.id);
    if (email.campaign_lead_id) {
      await supabase
        .from("campaign_leads")
        .update({ status: "bounced", last_error: "Mejl nije isporučen." })
        .eq("id", email.campaign_lead_id)
        .in("status", ["active", "paused", "completed"]);
    }
    // Trajno se blokira samo adresa koja ne postoji. Puno sanduče ili filter
    // za spam znači da ovaj mejl nije stigao, ne da adresa ne valja.
    if (match.bouncedAddress && match.severity === "hard") {
      await addToBlocklist(supabase, match.bouncedAddress, "bounce");
    }
    if (email.contact_id) {
      await markContactFailed(
        supabase,
        email.project_id,
        email.contact_id,
        owner.actor,
      );
    }
    await notify(supabase, [email.user_id], {
      kind: "bounce",
      title: `Mejl nije isporučen: ${match.bouncedAddress ?? email.to_email}`,
      body: email.subject,
      href: `/inbox?m=${inserted.id}`,
      dedupeKey: `inbox:${inserted.id}`,
    });
    return true;
  }

  let stop = match.kind === "reply";
  if (email.campaign_id) {
    const { data: campaign } = await supabase
      .from("campaigns")
      .select("stop_on_reply, stop_on_auto_reply")
      .eq("id", email.campaign_id)
      .maybeSingle();
    stop =
      match.kind === "reply"
        ? (campaign?.stop_on_reply ?? true)
        : (campaign?.stop_on_auto_reply ?? false);
  }

  if (match.kind === "reply") {
    await supabase
      .from("emails")
      .update({ replied_at: now })
      .eq("id", email.id);
  }

  if (email.campaign_lead_id && (stop || match.kind === "reply")) {
    await supabase
      .from("campaign_leads")
      .update(
        stop
          ? {
              status: match.kind === "reply" ? "replied" : "completed",
              replied_at: now,
              last_error:
                match.kind === "auto_reply" ? "Automatski odgovor." : null,
            }
          : // Kampanja ne staje na odgovor, ali se on beleži
            { replied_at: now },
      )
      .eq("id", email.campaign_lead_id)
      .in("status", ["active", "paused", "completed", "error"]);
  }

  if (match.kind === "reply" && email.contact_id) {
    await markContactReplied(
      supabase,
      email.project_id,
      email.contact_id,
      owner.actor,
    );
    // Beleška u istoriji kontakta (ne broji se kao kontaktiranje)
    await supabase.from("interactions").insert({
      project_id: email.project_id,
      contact_id: email.contact_id,
      user_id: email.user_id,
      type: "beleska",
      notes: `Primljen odgovor na „${email.subject}”${message.snippet ? `: ${message.snippet.slice(0, 200)}` : ""}`,
    });
  }

  // Javlja se svaki odgovor, i automatski („van kancelarije”)
  const label = match.kind === "auto_reply" ? "Automatski odgovor" : "Odgovor";
  await notify(supabase, await replyWatchers(supabase, email), {
    kind: "reply",
    title: `${label}: ${message.fromName || message.fromEmail}`,
    body: message.snippet || message.subject,
    href: `/inbox?m=${inserted.id}`,
    dedupeKey: `inbox:${inserted.id}`,
    pushUrl: `/api/inbox/${inserted.id}/open`,
    inboxId: inserted.id,
    pushThread: message.fromEmail,
  });

  return true;
}

// Ko treba da sazna za odgovor: pošiljalac (kod kampanje njen vlasnik) i
// ljudi kojima je kontakt dodeljen
async function replyWatchers(
  supabase: Client,
  email: SentEmail,
): Promise<number[]> {
  const ids = [email.user_id];
  if (email.contact_id) {
    const { data } = await supabase
      .from("assignments")
      .select("user_id")
      .eq("project_id", email.project_id)
      .eq("contact_id", email.contact_id);
    for (const row of data ?? []) {
      if (row.user_id !== null) ids.push(row.user_id);
    }
  }
  return ids;
}

function inboundToRecord(message: InboundMessage) {
  return {
    providerId: message.providerId,
    gmailThreadId: message.gmailThreadId,
    messageId: message.messageId,
    inReplyTo: message.inReplyTo,
    fromEmail: message.fromEmail,
    fromName: message.fromName,
    toEmail: message.toEmail,
    subject: message.subject,
    snippet: replySnippet(message.text),
    text: message.text,
    html: message.html,
    date: message.date,
  };
}

// Poruka obrisana između spiska i čitanja nije razlog da sinhronizacija stane
function skipMissing(error: unknown): null {
  if (error instanceof GmailApiError && error.status === 404) return null;
  throw error;
}

type HandleMessage = (message: InboundMessage) => Promise<void>;

// Vraća trenutak do kog je sanduče sigurno pročitano. Ako ponestane vremena
// (veliki zaostatak posle prekida), to je vreme poslednje obrađene poruke, pa
// sledeći krug nastavlja odatle.
async function syncGmailAccount(
  account: EmailAccountRow,
  index: SentIndex,
  since: Date,
  deadline: number,
  handle: HandleMessage,
): Promise<Date> {
  const startedAt = new Date();
  const token = await gmailAccessToken(account);
  // Od najstarije ka najnovijoj
  const listed = await listRecentMessages(token, since);

  let readUpTo = since;
  for (const item of listed) {
    if (Date.now() > deadline) return readUpTo;

    const meta = await getMessageMeta(token, item.id).catch(skipMissing);
    if (!meta) continue;
    const from = parseAddressHeader(meta.headers.get("from"));
    const relevant = looksRelevant(index, {
      fromEmail: from.email,
      threadId: item.threadId,
      inReplyTo: splitMessageIds(meta.headers.get("in-reply-to"))[0] ?? null,
      references: splitMessageIds(meta.headers.get("references")),
    });
    if (relevant) {
      const full = await getFullMessage(token, item.id).catch(skipMissing);
      if (full) await handle({ ...full, date: meta.date });
    }
    if (meta.date > readUpTo) readUpTo = meta.date;
  }
  return startedAt;
}

async function syncAccount(
  supabase: Client,
  account: EmailAccountRow,
  result: SyncResult,
  deadline: number,
): Promise<void> {
  const now = new Date();
  const firstSince = new Date(
    Math.max(
      new Date(account.created_at).getTime() - 86_400_000,
      now.getTime() - FIRST_SYNC_DAYS * 86_400_000,
    ),
  );

  // last_synced_at je vreme POKUŠAJA (određuje kad je nalog sledeći na redu),
  // a last_sync_ok_at dokle je stvarno pročitano. Dok Gmail ne radi, drugo
  // stoji, pa se posle prekida — koliko god trajao — čita od tačke gde se
  // stalo i nijedan odgovor se ne gubi.
  const patch: Database["public"]["Tables"]["email_accounts"]["Update"] = {
    last_synced_at: now.toISOString(),
    last_sync_error: null,
  };

  try {
    const index = await loadSentIndex(supabase, account.id);

    const handle: HandleMessage = async (message) => {
      const match = matchMessage(index, message, account.email);
      if (!match) return;

      const recorded = await recordInbound(
        supabase,
        { accountId: account.id, userId: null, actor: account.email },
        inboundToRecord(message),
        match,
      );
      if (!recorded) return;
      if (match.kind === "bounce") result.bounces += 1;
      else result.replies += 1;
    };

    if (account.provider === "gmail") {
      let readUpTo = now;
      if (!index.empty) {
        const lastOk = account.last_sync_ok_at
          ? new Date(account.last_sync_ok_at).getTime()
          : null;
        const since =
          lastOk === null
            ? firstSince
            : new Date(
                Math.max(
                  lastOk - 15 * 60_000,
                  now.getTime() - MAX_CATCH_UP_DAYS * 86_400_000,
                ),
              );
        readUpTo = await syncGmailAccount(
          account,
          index,
          since,
          deadline,
          handle,
        );
      }
      // Preklapanje od 15 minuta ne sme da vrati tačku unazad
      if (
        !account.last_sync_ok_at ||
        readUpTo > new Date(account.last_sync_ok_at)
      ) {
        patch.last_sync_ok_at = readUpTo.toISOString();
      }
    } else {
      const config = imapConfig(account);
      if (!config) return;

      const synced = await syncImapInbox(
        config,
        {
          uidValidity: account.imap_uidvalidity,
          lastUid: account.imap_last_uid,
        },
        firstSince,
        (info: ImapHeaderInfo) => !index.empty && looksRelevant(index, info),
      );
      for (const message of synced.messages) await handle(message);

      // Pozicija se pomera tek kad je sve upisano; pri grešci se isti deo
      // čita ponovo
      patch.imap_uidvalidity = synced.state.uidValidity;
      patch.imap_last_uid = synced.state.lastUid;
      patch.last_sync_ok_at = now.toISOString();
    }
  } catch (error) {
    result.errors += 1;
    const isAuth =
      (error instanceof GoogleAuthError && error.code === "invalid_grant") ||
      (error instanceof GmailApiError && error.kind === "auth");

    if (isAuth) {
      await markAccountBroken(
        supabase,
        account.id,
        "Google veza je istekla — poveži nalog ponovo.",
      );
    }

    patch.last_sync_error = (
      isImapAuthError(error)
        ? describeImapError(error)
        : error instanceof Error
          ? error.message
          : "Čitanje sandučeta nije uspelo."
    ).slice(0, 500);
  }

  await supabase.from("email_accounts").update(patch).eq("id", account.id);
}

// Čita sandučiće naloga za kampanje, najstarije pročitane prve
export async function syncInboxes(deadline: number): Promise<SyncResult> {
  const supabase = createClient();
  const result: SyncResult = { accounts: 0, replies: 0, bounces: 0, errors: 0 };

  const cutoff = new Date(
    Date.now() - SYNC_INTERVAL_MINUTES * 60_000,
  ).toISOString();

  const { data: accounts } = await supabase
    .from("email_accounts")
    .select("*")
    .neq("status", "broken")
    .or(`last_synced_at.is.null,last_synced_at.lt.${cutoff}`)
    .order("last_synced_at", { ascending: true, nullsFirst: true })
    .limit(500);

  // Nalozi bez čitanja (SMTP bez IMAP-a) nemaju last_synced_at i uvek su
  // na vrhu liste — izbacuju se pre obrade, da ne bi zauzeli mesto ostalima
  for (const account of (accounts ?? []).filter(canReadInbox)) {
    if (Date.now() > deadline) break;

    result.accounts += 1;
    await syncAccount(supabase, account, result, deadline);
  }

  return result;
}

// --- Odgovori na mejlove poslate iz kompozera (lični Gmail korisnika) ---
//
// Lični Gmail ima samo gmail.metadata, pa se ne pretražuje sanduče, nego se
// proverava nit svakog skoro poslatog mejla: poruka u niti koju nije poslao
// sam korisnik je odgovor.

const PERSONAL_BATCH = 40;
const PERSONAL_RECHECK_MINUTES = 60;
// Odgovor najčešće stiže ubrzo posle mejla, pa se sveži mejlovi proveravaju
// često — inače bi obaveštenje na telefonu kasnilo i do sat vremena
const PERSONAL_FRESH_DAYS = 7;
const PERSONAL_FRESH_RECHECK_MINUTES = 5;
const PERSONAL_LOOKBACK_DAYS = 30;

export async function syncPersonalReplies(
  deadline: number,
): Promise<{ checked: number; replies: number }> {
  const supabase = createClient();
  const outcome = { checked: 0, replies: 0 };

  const recheck = new Date(
    Date.now() - PERSONAL_RECHECK_MINUTES * 60_000,
  ).toISOString();
  const freshRecheck = new Date(
    Date.now() - PERSONAL_FRESH_RECHECK_MINUTES * 60_000,
  ).toISOString();
  const freshSince = new Date(
    Date.now() - PERSONAL_FRESH_DAYS * 86_400_000,
  ).toISOString();
  const since = new Date(
    Date.now() - PERSONAL_LOOKBACK_DAYS * 86_400_000,
  ).toISOString();

  const { data: rows, error } = await supabase
    .from("emails")
    .select(SENT_SELECT)
    .eq("status", "sent")
    .is("campaign_id", null)
    .is("account_id", null)
    .is("replied_at", null)
    .not("gmail_thread_id", "is", null)
    .gte("sent_at", since)
    .or(
      `reply_checked_at.is.null,reply_checked_at.lt.${recheck},and(sent_at.gte.${freshSince},reply_checked_at.lt.${freshRecheck})`,
    )
    .order("reply_checked_at", { ascending: true, nullsFirst: true })
    .limit(PERSONAL_BATCH);

  if (error || !rows?.length) return outcome;
  const emails = rows as SentEmail[];

  const userIds = [...new Set(emails.map((e) => e.user_id))];
  const { data: tokens } = await supabase
    .from("google_tokens")
    .select("user_id, google_email, refresh_token_enc, status")
    .in("user_id", userIds);

  const tokenByUser = new Map((tokens ?? []).map((t) => [t.user_id, t]));
  const accessByUser = new Map<number, string | null>();
  const checkedThreads = new Set<string>();
  const checkedIds: number[] = [];

  for (const email of emails) {
    if (Date.now() > deadline) break;
    checkedIds.push(email.id);

    const thread = email.gmail_thread_id!;
    if (checkedThreads.has(`${email.user_id}:${thread}`)) continue;
    checkedThreads.add(`${email.user_id}:${thread}`);

    const token = tokenByUser.get(email.user_id);
    if (!token || token.status !== "active") continue;

    if (!accessByUser.has(email.user_id)) {
      try {
        accessByUser.set(
          email.user_id,
          await mintAccessToken(decryptSecret(token.refresh_token_enc)),
        );
      } catch {
        accessByUser.set(email.user_id, null);
      }
    }
    const access = accessByUser.get(email.user_id);
    if (!access) continue;

    outcome.checked += 1;
    const messages = await getThreadMeta(access, thread).catch(() => []);
    const own = token.google_email.toLowerCase();
    const sentAt = email.sent_at ? new Date(email.sent_at).getTime() : 0;

    for (const meta of messages) {
      if (meta.date.getTime() <= sentAt) continue;
      if (meta.labelIds.includes("SENT") || meta.labelIds.includes("DRAFT")) {
        continue;
      }

      const from = parseAddressHeader(meta.headers.get("from"));
      if (!from.email || from.email === own) continue;

      const signals = {
        fromEmail: from.email,
        subject: meta.headers.get("subject") ?? null,
        headers: meta.headers,
        text: null,
      };
      const kind: InboxKind = isBounce(signals)
        ? "bounce"
        : isAutoReply(signals)
          ? "auto_reply"
          : "reply";

      const recorded = await recordInbound(
        supabase,
        { accountId: null, userId: email.user_id, actor: own },
        {
          providerId: meta.id,
          gmailThreadId: meta.threadId,
          messageId: splitMessageIds(meta.headers.get("message-id"))[0] ?? null,
          inReplyTo:
            splitMessageIds(meta.headers.get("in-reply-to"))[0] ?? null,
          fromEmail: from.email,
          fromName: from.name,
          toEmail: parseAddressHeader(meta.headers.get("to")).email,
          subject: signals.subject,
          snippet: meta.snippet,
          text: null,
          html: null,
          date: meta.date,
        },
        {
          email,
          kind,
          bouncedAddress: kind === "bounce" ? email.to_email : undefined,
          // Lični Gmail daje samo zaglavlja i kratak isečak teksta
          severity:
            kind === "bounce"
              ? bounceSeverity({ ...signals, text: meta.snippet })
              : undefined,
        },
      );
      if (recorded && kind === "reply") outcome.replies += 1;
    }
  }

  if (checkedIds.length > 0) {
    await supabase
      .from("emails")
      .update({ reply_checked_at: new Date().toISOString() })
      .in("id", checkedIds);
  }

  return outcome;
}
