import "server-only";

import { ATTACHMENTS_BUCKET } from "@/lib/constants";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret } from "./crypto";
import {
  getThreadHeaders,
  GoogleAuthError,
  mintAccessToken,
  sendGmailMessage,
} from "./google";
import {
  extractInlineImages,
  htmlToText,
  looksLikeHtml,
  textToHtml,
} from "./html";
import { buildMimeMessage, type MimeAttachment } from "./mime";
import { applyPlaceholders } from "./placeholders";
import { sanitizeEmailHtml } from "./sanitize";
import { advanceStatusForEmail } from "./status";
import { restoreInlineImages } from "./stored-images";

type Client = SupabaseClient<Database>;

export type EmailRow = Database["public"]["Tables"]["emails"]["Row"];

// Koliko dugo red sme da stoji u "sending" pre nego što ga smatramo
// zaglavljenim (proces pukao usred slanja)
const STUCK_MINUTES = 10;

// Koliko mejlova jedan cron poziv obradi — drži izvršavanje daleko od
// timeouta serverless funkcije
const BATCH_SIZE = 10;

const MAX_ERROR_LENGTH = 500;

// Po ovome se kontaktiranje koje je upisala aplikacija razlikuje od ručnog
const SENT_NOTE_PREFIX = "Poslat mejl:";

// Atomsko preuzimanje: uslovni UPDATE nad jednim redom. Ko prvi stigne dobija
// red, ostali (drugi cron poziv ili otkazivanje) dobijaju 0 redova. Time se
// mejl ne može poslati dvaput niti poslati posle otkazivanja.
export async function claimEmail(
  supabase: Client,
  emailId: number,
): Promise<EmailRow | null> {
  const { data } = await supabase
    .from("emails")
    .update({ status: "sending", claimed_at: new Date().toISOString() })
    .eq("id", emailId)
    .eq("status", "scheduled")
    .select()
    .maybeSingle();

  return data ?? null;
}

async function markFailed(
  supabase: Client,
  emailId: number,
  error: string,
): Promise<{ ok: false; error: string }> {
  await supabase
    .from("emails")
    .update({ status: "failed", error: error.slice(0, MAX_ERROR_LENGTH) })
    .eq("id", emailId);

  return { ok: false, error };
}

async function loadAttachments(
  supabase: Client,
  attachmentIds: number[],
): Promise<
  { ok: true; attachments: MimeAttachment[] } | { ok: false; error: string }
> {
  if (attachmentIds.length === 0) return { ok: true, attachments: [] };

  const { data: rows } = await supabase
    .from("attachment_templates")
    .select("id, name, storage_path, mime_type")
    .in("id", attachmentIds);

  if (!rows || rows.length !== attachmentIds.length) {
    return { ok: false, error: "Prilog je u međuvremenu obrisan." };
  }

  const attachments: MimeAttachment[] = [];
  for (const row of rows) {
    const content = await downloadAttachment(supabase, row.storage_path);

    if (!content) {
      return {
        ok: false,
        error: `Prilog „${row.name}” nije mogao da se učita.`,
      };
    }

    attachments.push({
      filename: row.name,
      mimeType: row.mime_type,
      content,
    });
  }

  return { ok: true, attachments };
}

// Isti prilog ide uz stotine mejlova, a svako skidanje iz Storage-a se plaća
// kao egress. Putanja nosi vremensku oznaku i fajl se nikad ne menja na istoj
// putanji, pa je bezbedno pamtiti ga dok god serverless instanca živi.
const ATTACHMENT_CACHE_MAX_BYTES = 50 * 1024 * 1024;
const attachmentCache = new Map<string, Uint8Array>();
let attachmentCacheBytes = 0;

async function downloadAttachment(
  supabase: Client,
  storagePath: string,
): Promise<Uint8Array | null> {
  const cached = attachmentCache.get(storagePath);
  if (cached) return cached;

  const { data: file } = await supabase.storage
    .from(ATTACHMENTS_BUCKET)
    .download(storagePath);
  if (!file) return null;

  const content = new Uint8Array(await file.arrayBuffer());

  // Najstariji unosi ispadaju prvi (Map čuva redosled umetanja)
  while (
    attachmentCache.size > 0 &&
    attachmentCacheBytes + content.byteLength > ATTACHMENT_CACHE_MAX_BYTES
  ) {
    const [oldestPath, oldest] = attachmentCache.entries().next().value!;
    attachmentCache.delete(oldestPath);
    attachmentCacheBytes -= oldest.byteLength;
  }
  attachmentCache.set(storagePath, content);
  attachmentCacheBytes += content.byteLength;

  return content;
}

type ThreadInfo = {
  threadId: string;
  inReplyTo: string | null;
  references: string | null;
};

// Follow up ide u nit mejla na koji odgovara. Ako original nije poslat ili
// je obrisan, mejl prosto ide kao zaseban — slanje se zbog toga ne obara.
async function resolveThread(
  supabase: Client,
  accessToken: string,
  replyToEmailId: number,
): Promise<ThreadInfo | null> {
  const { data: parent } = await supabase
    .from("emails")
    .select("status, gmail_message_id, gmail_thread_id")
    .eq("id", replyToEmailId)
    .maybeSingle();

  if (!parent || parent.status !== "sent" || !parent.gmail_message_id) {
    return null;
  }

  const headers = await getThreadHeaders(accessToken, parent.gmail_message_id);

  return {
    // Mejlovi poslati pre čuvanja niti su je sami započeli, a Gmailov id
    // niti je id njenog prvog mejla
    threadId:
      headers?.threadId ?? parent.gmail_thread_id ?? parent.gmail_message_id,
    inReplyTo: headers?.messageId ?? null,
    references: headers?.messageId
      ? [headers.references, headers.messageId].filter(Boolean).join(" ")
      : null,
  };
}

// Mejl poslat iz aplikacije se evidentira isto kao ručno kontaktiranje, pa ga
// postojeća analitika (lib/analytics.ts) hvata bez ikakve izmene.
// Greške ovde ne obaraju slanje — mejl je već otišao.
async function logSentEmail(
  supabase: Client,
  email: EmailRow,
  subject: string,
  senderEmail: string,
): Promise<void> {
  if (!email.contact_id) return;

  // Ako je pošiljalac isto kontaktiranje već upisao ručno dok je mejl čekao
  // slanje, drugi red bi ga duplirao — i u istoriji kontakta i u analitici.
  // Gleda se prozor od pripreme mejla do sada, i to samo ručni unosi: redovi
  // koje je upisala aplikacija (drugi mejl istom kontaktu) nisu duplikat.
  const { data: since } = await supabase
    .from("interactions")
    .select("notes")
    .eq("project_id", email.project_id)
    .eq("contact_id", email.contact_id)
    .eq("user_id", email.user_id)
    .eq("type", "email")
    .gte("created_at", email.created_at)
    .limit(20);

  const loggedByHand = (since ?? []).some(
    (row) => !(row.notes ?? "").startsWith(SENT_NOTE_PREFIX),
  );

  if (!loggedByHand) {
    await supabase.from("interactions").insert({
      project_id: email.project_id,
      contact_id: email.contact_id,
      user_id: email.user_id,
      type: "email",
      notes: `${SENT_NOTE_PREFIX} „${subject}”`,
    });
  }

  await advanceStatusForEmail(
    supabase,
    email.project_id,
    email.contact_id,
    email.id,
    senderEmail,
  );
}

// Šalje red koji je već preuzet (status='sending'). Isti put koriste i
// trenutno slanje iz kompozera i cron za zakazane mejlove.
// Nikad ne baca: neočekivana greška (npr. mreža) bi inače ostavila red
// zaglavljen u "sending" do sledećeg čišćenja.
export async function sendClaimedEmail(
  supabase: Client,
  email: EmailRow,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    return await send(supabase, email);
  } catch {
    return markFailed(supabase, email.id, "Neočekivana greška pri slanju.");
  }
}

async function send(
  supabase: Client,
  email: EmailRow,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [{ data: token }, { data: sender }] = await Promise.all([
    supabase
      .from("google_tokens")
      .select("id, google_email, refresh_token_enc, status")
      .eq("user_id", email.user_id)
      .maybeSingle(),
    supabase
      .from("users")
      .select("full_name, email")
      .eq("id", email.user_id)
      .maybeSingle(),
  ]);

  if (!token) {
    return markFailed(supabase, email.id, "Gmail nalog nije povezan.");
  }
  if (token.status === "broken") {
    return markFailed(
      supabase,
      email.id,
      "Gmail veza je prekinuta — poveži nalog ponovo na stranici Mejlovi.",
    );
  }

  let accessToken: string;
  try {
    accessToken = await mintAccessToken(decryptSecret(token.refresh_token_enc));
  } catch (error) {
    if (error instanceof GoogleAuthError && error.code === "invalid_grant") {
      await supabase
        .from("google_tokens")
        .update({ status: "broken", updated_at: new Date().toISOString() })
        .eq("id", token.id);

      return markFailed(
        supabase,
        email.id,
        "Gmail veza je istekla — poveži nalog ponovo na stranici Mejlovi.",
      );
    }

    return markFailed(supabase, email.id, "Neuspešna prijava na Gmail.");
  }

  const senderData = {
    full_name: sender?.full_name ?? null,
    email: sender?.email ?? token.google_email,
  };

  // Zaštitna mreža: ako je u tekstu ostao {{placeholder}} (npr. iz šablona
  // koji korisnik nije pregledao), zamenjuje se pre slanja
  let subject = email.subject;
  let body = await restoreInlineImages(supabase, email.body);

  if (email.contact_id) {
    const { data: contact } = await supabase
      .from("contacts")
      .select(
        "first_name, last_name, company, job_title, city, gender, vocative",
      )
      .eq("id", email.contact_id)
      .maybeSingle();

    if (contact) {
      subject = applyPlaceholders(subject, contact, senderData);
      body = applyPlaceholders(body, contact, senderData);
    }
  }

  const attachments = await loadAttachments(supabase, email.attachment_ids);
  if (!attachments.ok) {
    return markFailed(supabase, email.id, attachments.error);
  }

  const thread = email.reply_to_email_id
    ? await resolveThread(supabase, accessToken, email.reply_to_email_id)
    : null;

  // Telo je HTML (formatiran tekst, slike); stariji zapisi su čist tekst i
  // konvertuju se ovde. Nalepljene slike (data: URL) postaju cid: delovi.
  const { html, images } = extractInlineImages(
    looksLikeHtml(body) ? sanitizeEmailHtml(body) : textToHtml(body),
  );

  const mime = buildMimeMessage({
    from: token.google_email,
    // Bez ovoga primalac u sandučetu vidi samo golu adresu
    fromName: senderData.full_name,
    to: email.to_email,
    cc: email.cc,
    bcc: email.bcc,
    subject,
    inReplyTo: thread?.inReplyTo,
    references: thread?.references,
    bodyText: htmlToText(html),
    bodyHtml: html,
    inlineImages: images,
    attachments: attachments.attachments,
  });

  const result = await sendGmailMessage(
    accessToken,
    mime,
    thread?.threadId ?? null,
  );
  if (!result.ok) {
    return markFailed(supabase, email.id, result.error);
  }

  await supabase
    .from("emails")
    .update({
      status: "sent",
      sent_at: new Date().toISOString(),
      gmail_message_id: result.messageId,
      gmail_thread_id: result.threadId,
      error: null,
    })
    .eq("id", email.id);

  await logSentEmail(supabase, email, subject, senderData.email);

  return { ok: true };
}

export type ProcessResult = {
  sent: number;
  failed: number;
  skipped: number;
  swept: number;
  // Popunjeno samo kad ni upit ne prođe (npr. tabele još nisu napravljene);
  // vidi se u net._http_response, pa se cron ne pravi da radi kad ne radi
  error?: string;
};

// Ulazna tačka za cron: pokupi dospele zakazane mejlove i pošalji ih
export async function processDueEmails(): Promise<ProcessResult> {
  const supabase = createClient();

  const stuckCutoff = new Date(
    Date.now() - STUCK_MINUTES * 60 * 1000,
  ).toISOString();

  const { data: swept } = await supabase
    .from("emails")
    .update({
      status: "failed",
      error: "Slanje je prekinuto pre nego što se završilo.",
    })
    .eq("status", "sending")
    .lt("claimed_at", stuckCutoff)
    .select("id");

  const { data: due, error: dueError } = await supabase
    .from("emails")
    .select("id")
    .eq("status", "scheduled")
    .lte("scheduled_at", new Date().toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(BATCH_SIZE);

  if (dueError) {
    return {
      sent: 0,
      failed: 0,
      skipped: 0,
      swept: swept?.length ?? 0,
      error: dueError.message,
    };
  }

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of due ?? []) {
    const claimed = await claimEmail(supabase, row.id);
    // Otkazan ili preuzet od paralelnog poziva u međuvremenu
    if (!claimed) {
      skipped += 1;
      continue;
    }

    const result = await sendClaimedEmail(supabase, claimed);
    if (result.ok) sent += 1;
    else failed += 1;
  }

  return { sent, failed, skipped, swept: swept?.length ?? 0 };
}
