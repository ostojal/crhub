import "server-only";

import { logAudit } from "@/lib/audit";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { ATTACHMENTS_BUCKET } from "@/lib/constants";
import type { Database } from "@/lib/database.types";
import { isoDay } from "@/lib/dates";
import { notify } from "@/lib/notifications";
import { chunks } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret } from "./crypto";
import {
  getThreadHeaders,
  failedBeforeRequest,
  GoogleAuthError,
  mintAccessToken,
  sendGmailMessage,
  type GmailSendResult,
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
import { UNKNOWN_OUTCOME } from "./smtp";
import {
  advanceStatusForEmail,
  markContactFailed,
  revertStatusAfterCancel,
} from "./status";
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
// Duga lista kontakata ne staje u adresu jednog upita
const CONTACTS_PER_QUERY = 200;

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

export type SendResult =
  | { ok: true }
  | {
      ok: false;
      error: string;
      // Mejl nije propao, nego je vraćen u red i ide sam u ovo vreme
      retryAt?: string;
    };

async function markFailed(
  supabase: Client,
  email: Pick<EmailRow, "id" | "project_id" | "contact_id">,
  error: string,
): Promise<{ ok: false; error: string }> {
  await supabase
    .from("emails")
    .update({ status: "failed", error: error.slice(0, MAX_ERROR_LENGTH) })
    .eq("id", email.id);

  if (email.contact_id) {
    await markContactFailed(
      supabase,
      email.project_id,
      email.contact_id,
      "sistem",
    );
  }

  return { ok: false, error };
}

// Koliko se čeka pre sledećeg pokušaja (minuti). Ograničenje slanja kod
// Gmail-a ume da traje satima, a obična greška servera par minuta.
const RETRY_MINUTES = {
  rate: [15, 30, 60, 120, 240, 480, 720],
  temporary: [2, 5, 15, 30, 60, 120],
} as const;

// Privremena smetnja (Gmail ne radi ili ima previše zahteva): mejl se vraća
// u red i cron ga šalje ponovo. Tek kad svi pokušaji propadnu, dobija
// status "Neuspelo".
async function postpone(
  supabase: Client,
  email: EmailRow,
  kind: keyof typeof RETRY_MINUTES,
  error: string,
  retryAt: string | null = null,
): Promise<SendResult> {
  const delays = RETRY_MINUTES[kind];
  if (email.attempts >= delays.length) {
    return markFailed(supabase, email, error);
  }

  const at = new Date(
    Math.max(
      Date.now() + delays[email.attempts] * 60_000,
      retryAt ? new Date(retryAt).getTime() + 60_000 : 0,
    ),
  ).toISOString();

  const { error: updateError } = await supabase
    .from("emails")
    .update({
      status: "scheduled",
      claimed_at: null,
      scheduled_at: at,
      attempts: email.attempts + 1,
      error: `Pokušaj ${email.attempts + 1} nije uspeo: ${error}`.slice(
        0,
        MAX_ERROR_LENGTH,
      ),
    })
    .eq("id", email.id);
  if (updateError) return markFailed(supabase, email, error);

  if (kind === "rate") {
    // Ograničenje važi za ceo nalog, pa čekaju i ostali mejlovi istog
    // pošiljaoca — uzaludni pokušaji bi ga samo produžili
    await supabase
      .from("emails")
      .update({ scheduled_at: at })
      .eq("user_id", email.user_id)
      .eq("status", "scheduled")
      .is("campaign_id", null)
      .lt("scheduled_at", at);
  }

  return { ok: false, error, retryAt: at };
}

async function markGmailBroken(
  supabase: Client,
  tokenId: number,
  userId: number,
): Promise<void> {
  const { data } = await supabase
    .from("google_tokens")
    .update({ status: "broken", updated_at: new Date().toISOString() })
    .eq("id", tokenId)
    .neq("status", "broken")
    .select("google_email")
    .maybeSingle();
  if (!data) return;

  await notify(supabase, [userId], {
    kind: "gmail",
    title: "Veza sa tvojim Gmail nalogom je prekinuta",
    body: `Mejlovi sa ${data.google_email} ne odlaze dok ga ponovo ne povežeš na strani Mejlovi.`,
    href: "/mejlovi",
    dedupeKey: `gmail:${tokenId}:${isoDay()}`,
  });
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
// Nikad ne baca: neočekivana greška bi inače ostavila red zaglavljen u
// "sending" do sledećeg čišćenja.
export async function sendClaimedEmail(
  supabase: Client,
  email: EmailRow,
): Promise<SendResult> {
  try {
    return await send(supabase, email);
  } catch (error) {
    console.error(`[emails] Slanje mejla ${email.id} nije uspelo:`, error);
    return markFailed(supabase, email, "Neočekivana greška pri slanju.");
  }
}

async function send(supabase: Client, email: EmailRow): Promise<SendResult> {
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
    return markFailed(supabase, email, "Gmail nalog nije povezan.");
  }
  if (token.status === "broken") {
    return markFailed(
      supabase,
      email,
      "Gmail veza je prekinuta — poveži nalog ponovo na stranici Mejlovi.",
    );
  }

  let accessToken: string;
  try {
    accessToken = await mintAccessToken(decryptSecret(token.refresh_token_enc));
  } catch (error) {
    if (error instanceof GoogleAuthError && error.code === "invalid_grant") {
      await markGmailBroken(supabase, token.id, email.user_id);
      return markFailed(
        supabase,
        email,
        "Gmail veza je istekla — poveži nalog ponovo na stranici Mejlovi.",
      );
    }

    // Google trenutno ne odgovara; ništa još nije poslato, pa je ponovni
    // pokušaj bezbedan
    return postpone(
      supabase,
      email,
      "temporary",
      "Prijava na Gmail trenutno ne radi.",
    );
  }

  const senderData = {
    full_name: sender?.full_name ?? null,
    email: sender?.email ?? token.google_email,
  };

  // Zaštitna mreža: ako je u tekstu ostao {{placeholder}} (npr. iz šablona
  // koji korisnik nije pregledao), zamenjuje se pre slanja
  let subject = email.subject;
  let body = await restoreInlineImages(supabase, email.body);
  // Posle slanja se čuva tekst kakav je otišao (slike ostaju kao linkovi)
  let savedBody = email.body;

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
      savedBody = applyPlaceholders(savedBody, contact, senderData);
    }
  }

  const attachments = await loadAttachments(supabase, email.attachment_ids);
  if (!attachments.ok) {
    return markFailed(supabase, email, attachments.error);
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

  let result: GmailSendResult;
  try {
    result = await sendGmailMessage(
      accessToken,
      mime,
      thread?.threadId ?? null,
    );
  } catch (error) {
    if (failedBeforeRequest(error)) {
      return postpone(
        supabase,
        email,
        "temporary",
        "Gmail trenutno ne odgovara.",
      );
    }
    // Veza je pukla posle kretanja zahteva: mejl je možda i otišao, pa bi
    // automatski ponovni pokušaj mogao da ga pošalje dvaput
    return markFailed(supabase, email, UNKNOWN_OUTCOME);
  }

  if (!result.ok) {
    if (result.kind === "rate" || result.kind === "temporary") {
      return postpone(
        supabase,
        email,
        result.kind,
        result.kind === "rate"
          ? `Gmail trenutno ograničava slanje (${result.error})`
          : `Gmail trenutno ne radi (${result.error})`,
        result.retryAt,
      );
    }
    if (result.kind === "auth") {
      await markGmailBroken(supabase, token.id, email.user_id);
      return markFailed(
        supabase,
        email,
        `Gmail je odbio pristup — poveži nalog ponovo na stranici Mejlovi. (${result.error})`,
      );
    }
    return markFailed(supabase, email, result.error);
  }

  const sentPatch = {
    status: "sent" as const,
    sent_at: new Date().toISOString(),
    subject,
    body: savedBody,
    gmail_message_id: result.messageId,
    gmail_thread_id: result.threadId,
    error: null,
  };
  const { error: saveError } = await supabase
    .from("emails")
    .update(sentPatch)
    .eq("id", email.id);
  if (saveError) {
    // Mejl je otišao; bez ovog upisa bi kasnije bio proglašen neuspelim
    await supabase.from("emails").update(sentPatch).eq("id", email.id);
  }

  await logSentEmail(supabase, email, subject, senderData.email);

  return { ok: true };
}

export type ProcessResult = {
  sent: number;
  failed: number;
  skipped: number;
  // Vraćeni u red zbog privremene smetnje kod Gmail-a
  postponed: number;
  // Zaustavljeni jer je pošiljaocu ukinut pristup ili je kontakt obrisan
  cancelled: number;
  swept: number;
  // Popunjeno samo kad ni upit ne prođe (npr. tabele još nisu napravljene);
  // vidi se u net._http_response, pa se cron ne pravi da radi kad ne radi
  error?: string;
};

// Zašto zakazan mejl više ne sme da ode. Od zakazivanja može da prođe mesec
// dana, pa se pristup proverava ponovo, u trenutku slanja.
async function cancelReason(
  supabase: Client,
  email: EmailRow,
): Promise<string | null> {
  const [{ data: sender }, { data: contact }, { data: assignment }] =
    await Promise.all([
      supabase
        .from("users")
        .select("role")
        .eq("id", email.user_id)
        .maybeSingle(),
      email.contact_id
        ? supabase
            .from("contacts")
            .select("deleted_at")
            .eq("id", email.contact_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      email.contact_id
        ? supabase
            .from("assignments")
            .select("id")
            .eq("project_id", email.project_id)
            .eq("contact_id", email.contact_id)
            .eq("user_id", email.user_id)
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  if (!sender?.role) return "Pošiljaocu je ukinut pristup aplikaciji.";
  if (contact?.deleted_at) return "Kontakt je u međuvremenu obrisan.";
  // Admin i urednik rade sa svim kontaktima (isto kao hasContactAccess)
  if (sender.role === "user" && email.contact_id && !assignment) {
    return "Pošiljaocu je ukinut pristup ovom kontaktu.";
  }
  return null;
}

async function cancelClaimed(
  supabase: Client,
  email: EmailRow,
  reason: string,
): Promise<void> {
  await supabase
    .from("emails")
    .update({ status: "cancelled", error: reason })
    .eq("id", email.id);
  if (email.contact_id) {
    await revertStatusAfterCancel(
      supabase,
      email.project_id,
      email.contact_id,
      "sistem",
    );
  }
  await logAudit(supabase, {
    action: "email.cancelled",
    actor: "sistem",
    projectId: email.project_id,
    contactId: email.contact_id,
    subject: email.subject,
    details: { reason, to: email.to_email },
  });
}

// Otkazuje sve što je korisnik zakazao — zove se čim mu se ukine pristup, da
// se zakazani mejlovi ne probude ako mu se pristup kasnije vrati
export async function cancelScheduledForUser(
  supabase: Client,
  userId: number,
  reason: string,
  actor = "sistem",
): Promise<number> {
  return cancelScheduledEmails(supabase, { userId }, reason, actor);
}

// Otkazuje zakazane mejlove koji odgovaraju svim zadatim uslovima
export async function cancelScheduledEmails(
  supabase: Client,
  filter: { userId?: number; projectId?: number; contactIds?: number[] },
  reason: string,
  actor = "sistem",
): Promise<number> {
  if (filter.contactIds && filter.contactIds.length > CONTACTS_PER_QUERY) {
    let total = 0;
    for (const part of chunks(filter.contactIds, CONTACTS_PER_QUERY)) {
      total += await cancelScheduledEmails(
        supabase,
        { ...filter, contactIds: part },
        reason,
        actor,
      );
    }
    return total;
  }

  let query = supabase
    .from("emails")
    .update({ status: "cancelled", error: reason })
    .eq("status", "scheduled");
  if (filter.userId !== undefined) query = query.eq("user_id", filter.userId);
  if (filter.projectId !== undefined) {
    query = query.eq("project_id", filter.projectId);
  }
  if (filter.contactIds) query = query.in("contact_id", filter.contactIds);
  const { data } = await query.select(
    "id, project_id, contact_id, subject, to_email",
  );

  for (const email of data ?? []) {
    if (!email.contact_id) continue;
    await revertStatusAfterCancel(
      supabase,
      email.project_id,
      email.contact_id,
      actor,
    );
  }
  await logAudit(
    supabase,
    (data ?? []).map((email) => ({
      action: "email.cancelled" as const,
      actor,
      projectId: email.project_id,
      contactId: email.contact_id,
      subject: email.subject,
      details: { reason, to: email.to_email },
    })),
  );
  return data?.length ?? 0;
}

// Red koji predugo stoji u "sending": proces je pukao usred slanja, pa se ne
// zna da li je mejl otišao. Ne šalje se ponovo sam od sebe — bolje da čovek
// proveri nego da primalac dobije isti mejl dvaput.
async function sweepStuck(supabase: Client): Promise<number> {
  const stuckCutoff = new Date(
    Date.now() - STUCK_MINUTES * 60 * 1000,
  ).toISOString();

  const { data: swept } = await supabase
    .from("emails")
    .update({ status: "failed", error: UNKNOWN_OUTCOME })
    .eq("status", "sending")
    .lt("claimed_at", stuckCutoff)
    .select("id, project_id, contact_id, campaign_lead_id, campaign_step");

  for (const email of swept ?? []) {
    if (email.campaign_lead_id && email.campaign_step) {
      await supabase
        .from("campaign_leads")
        .update({ status: "error", last_error: UNKNOWN_OUTCOME })
        .eq("id", email.campaign_lead_id)
        .eq("next_step", email.campaign_step)
        .eq("status", "active");
    }
    if (email.contact_id) {
      await markContactFailed(
        supabase,
        email.project_id,
        email.contact_id,
        "sistem",
      );
    }
  }
  return swept?.length ?? 0;
}

// Ulazna tačka za cron: pokupi dospele zakazane mejlove i pošalji ih
export async function processDueEmails(
  deadline = Date.now() + 40_000,
): Promise<ProcessResult> {
  const supabase = createClient();
  const result: ProcessResult = {
    sent: 0,
    failed: 0,
    skipped: 0,
    postponed: 0,
    cancelled: 0,
    swept: await sweepStuck(supabase),
  };

  const { data: due, error: dueError } = await supabase
    .from("emails")
    .select("id")
    .eq("status", "scheduled")
    .lte("scheduled_at", new Date().toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(BATCH_SIZE);

  if (dueError) return { ...result, error: dueError.message };

  for (const row of due ?? []) {
    // Ostatak ide u sledećem minutu — bolje nego da funkcija istekne usred
    // slanja
    if (Date.now() > deadline) break;

    const claimed = await claimEmail(supabase, row.id);
    // Otkazan, pomeren ili preuzet od paralelnog poziva u međuvremenu
    if (!claimed) {
      result.skipped += 1;
      continue;
    }

    const reason = await cancelReason(supabase, claimed);
    if (reason) {
      await cancelClaimed(supabase, claimed, reason);
      result.cancelled += 1;
      continue;
    }

    // Blokada koja je postojala pri zakazivanju je već pokazana pošiljaocu i
    // on je odlučio da pošalje; ona koja je stigla kasnije (odjava,
    // neisporučeno) nije
    const blocked = (await findBlocked(supabase, [claimed.to_email])).get(
      claimed.to_email.toLowerCase(),
    );
    const outcome =
      blocked && blocked.since > claimed.created_at
        ? await markFailed(
            supabase,
            claimed,
            blocked.reason === "unsubscribe"
              ? "Primalac se u međuvremenu odjavio."
              : "Adresa je u međuvremenu blokirana.",
          )
        : await sendClaimedEmail(supabase, claimed);

    if (outcome.ok) {
      result.sent += 1;
    } else if ("retryAt" in outcome && outcome.retryAt) {
      result.postponed += 1;
    } else {
      result.failed += 1;
      await notify(supabase, [claimed.user_id], {
        kind: "send_failed",
        title: `Mejl nije poslat: ${claimed.to_email}`,
        body: outcome.error,
        href: claimed.contact_id
          ? `/contacts/${claimed.contact_id}`
          : "/mejlovi",
        dedupeKey: `failed:${claimed.id}`,
      });
    }
  }

  return result;
}
