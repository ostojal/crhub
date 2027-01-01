"use server";

import { sendFromAccount } from "@/lib/campaigns/accounts";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { INBOX_LABELS } from "@/lib/campaigns/constants";
import { scheduleLeadFollowUp } from "@/lib/campaigns/lead-schedule";
import {
  COMMUNICATION_STATUSES,
  INTERESTED_TAG,
  MAX_BODY_CHARS,
} from "@/lib/constants";
import { setContactStatus } from "@/lib/contact-status";
import { checkRole, type CurrentUser } from "@/lib/dal";
import { isInterestTag } from "@/lib/interest-tags";
import { formatDateTime } from "@/lib/dates";
import type { InboxLabel, InboxMessageRow } from "@/lib/database.types";
import { extractInlineImages, htmlToText, isEmptyHtml } from "@/lib/email/html";
import { sanitizeEmailHtml } from "@/lib/email/sanitize";
import { replySubject } from "@/lib/email/reply";
import { claimEmail, sendClaimedEmail } from "@/lib/email/send";
import {
  restoreInlineImages,
  storeInlineImages,
} from "@/lib/email/stored-images";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { isId, isOneOf } from "@/lib/validate";
import { revalidatePath } from "next/cache";

const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";

function revalidateInbox() {
  revalidatePath("/inbox");
}

// Admin i urednik vide sve odgovore; korisnik samo odgovore na svoje mejlove
function canSee(me: CurrentUser, message: Pick<InboxMessageRow, "user_id">) {
  return (
    me.role === "admin" || me.role === "editor" || message.user_id === me.id
  );
}

async function loadMessage(id: number) {
  const me = await checkRole("admin", "editor", "user");
  if (!me) return { ok: false as const, error: NO_PERMISSION };
  if (!isId(id)) return { ok: false as const, error: "Nepoznata poruka." };

  const supabase = createClient();
  const { data: message } = await supabase
    .from("inbox_messages")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!message || !canSee(me, message)) {
    return { ok: false as const, error: "Poruka ne postoji." };
  }

  return { ok: true as const, me, message, supabase };
}

export async function markInboxRead(
  ids: number[],
  read: boolean,
): Promise<ActionResult> {
  const me = await checkRole("admin", "editor", "user");
  if (!me) return { ok: false, error: NO_PERMISSION };

  const valid = [...new Set(ids)].filter(isId).slice(0, 500);
  if (valid.length === 0) return { ok: true };

  const supabase = createClient();
  let query = supabase
    .from("inbox_messages")
    .update({ is_read: read })
    .in("id", valid);
  if (me.role === "user") query = query.eq("user_id", me.id);

  const { error } = await query;
  if (error) return { ok: false, error: "Greška pri izmeni." };

  revalidateInbox();
  return { ok: true };
}

// Oznaka odgovora se prenosi i u CRM: "Zainteresovan" postavlja oznaku
// interesa, "Nije zainteresovan" status "Odbijeno"
export async function setInboxLabel(
  id: number,
  label: InboxLabel | null,
): Promise<ActionResult> {
  const loaded = await loadMessage(id);
  if (!loaded.ok) return loaded;
  const { me, message, supabase } = loaded;

  if (label !== null && !isOneOf(label, INBOX_LABELS)) {
    return { ok: false, error: "Nepoznata oznaka." };
  }

  const { error } = await supabase
    .from("inbox_messages")
    .update({ label, is_read: true })
    .eq("id", id);
  if (error) return { ok: false, error: "Greška pri čuvanju oznake." };

  if (message.contact_id && message.project_id) {
    // Oznaku je admin mogao da obriše sa spiska — tada se ne upisuje
    if (label === "interested" && (await isInterestTag(INTERESTED_TAG))) {
      await setContactStatus(
        supabase,
        message.project_id,
        message.contact_id,
        { interest_tag: INTERESTED_TAG },
        me.email,
      );
    } else if (label === "not_interested") {
      await setContactStatus(
        supabase,
        message.project_id,
        message.contact_id,
        { communication_status: "Odbijeno" },
        me.email,
      );
    }
  }

  revalidateInbox();
  revalidatePath("/contacts");
  return { ok: true, message: "Oznaka je sačuvana." };
}

// Status kontakta u CRM-u menja se direktno iz poruke. Ko vidi poruku (admin,
// urednik ili korisnik kome je odgovoreno) sme i da upiše ishod razgovora.
export async function setInboxContactStatus(
  id: number,
  status: string,
): Promise<ActionResult> {
  const loaded = await loadMessage(id);
  if (!loaded.ok) return loaded;
  const { me, message, supabase } = loaded;

  if (!message.contact_id || !message.project_id) {
    return { ok: false, error: "Poruka nije povezana sa kontaktom." };
  }
  if (!isOneOf(status, COMMUNICATION_STATUSES)) {
    return { ok: false, error: "Nepoznat status." };
  }

  const saved = await setContactStatus(
    supabase,
    message.project_id,
    message.contact_id,
    { communication_status: status },
    me.email,
  );
  if (!saved) return { ok: false, error: "Greška pri izmeni statusa." };

  revalidateInbox();
  revalidatePath("/");
  revalidatePath("/contacts");
  revalidatePath("/moji-kontakti");
  revalidatePath(`/contacts/${message.contact_id}`);
  return { ok: true, message: `Status kontakta: ${status}.` };
}

// Sledeći follow up leada iz ove poruke ide tek od izabranog datuma (npr.
// kad se osoba vrati sa odmora). Raspored kampanje menjaju admin i urednik.
export async function scheduleInboxFollowUp(
  id: number,
  date: string,
): Promise<ActionResult> {
  const loaded = await loadMessage(id);
  if (!loaded.ok) return loaded;
  const { me, message, supabase } = loaded;

  if (me.role !== "admin" && me.role !== "editor") {
    return { ok: false, error: NO_PERMISSION };
  }
  if (!message.campaign_lead_id) {
    return { ok: false, error: "Poruka nije vezana za lead kampanje." };
  }
  if (typeof date !== "string") {
    return { ok: false, error: "Izaberi datum." };
  }

  const result = await scheduleLeadFollowUp(
    supabase,
    message.campaign_lead_id,
    date,
  );
  if (!result.ok) return result;

  await supabase.from("inbox_messages").update({ is_read: true }).eq("id", id);

  revalidateInbox();
  if (message.campaign_id) revalidatePath(`/kampanje/${message.campaign_id}`);
  return {
    ok: true,
    message: `Follow up je zakazan — ide najranije ${result.sendAt}.`,
  };
}

// Odgovor iz Unibox-a ide sa istog naloga i u istu nit
export async function replyToInboxMessage(
  id: number,
  bodyHtml: string,
  // Pošiljalac je video upozorenje da je adresa blokirana i ipak šalje
  allowBlocked = false,
): Promise<ActionResult> {
  const loaded = await loadMessage(id);
  if (!loaded.ok) return loaded;
  const { me, message, supabase } = loaded;

  if (typeof bodyHtml !== "string" || bodyHtml.length > MAX_BODY_CHARS) {
    return { ok: false, error: "Poruka je prevelika." };
  }
  const html = sanitizeEmailHtml(bodyHtml);
  if (isEmptyHtml(html)) return { ok: false, error: "Napiši poruku." };
  if (!message.project_id) {
    return { ok: false, error: "Poruka nije vezana za projekat." };
  }
  if (allowBlocked !== true) {
    const blocked = await findBlocked(supabase, [message.from_email]);
    if (blocked.size > 0) {
      return {
        ok: false,
        error: "Adresa je na listi blokiranih. Osveži stranu i potvrdi slanje.",
      };
    }
  }

  const { data: original } = message.email_id
    ? await supabase
        .from("emails")
        .select("id, subject, message_id, campaign_id")
        .eq("id", message.email_id)
        .maybeSingle()
    : { data: null };

  const subject = replySubject(message.subject || original?.subject || "");

  // Odgovor na mejl iz kompozera ide sa ličnog Gmail-a, istim putem kao
  // svaki drugi mejl iz aplikacije
  if (message.account_id === null) {
    if (message.user_id !== me.id) {
      return {
        ok: false,
        error: "Na ovaj mejl može da odgovori samo onaj ko ga je poslao.",
      };
    }

    const stored = await storeInlineImages(supabase, html);
    if (!stored.ok)
      return { ok: false, error: "Slike nisu mogle da se sačuvaju." };

    const { data: email, error } = await supabase
      .from("emails")
      .insert({
        project_id: message.project_id,
        contact_id: message.contact_id,
        user_id: me.id,
        to_email: message.from_email,
        subject,
        body: stored.html,
        reply_to_email_id: message.email_id,
        status: "scheduled",
        scheduled_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (error || !email) return { ok: false, error: "Greška pri slanju." };

    const claimed = await claimEmail(supabase, email.id);
    if (!claimed) return { ok: false, error: "Mejl je već u slanju." };
    const result = await sendClaimedEmail(supabase, claimed);
    if (!result.ok && result.retryAt) {
      await supabase
        .from("inbox_messages")
        .update({ is_read: true })
        .eq("id", id);
      revalidateInbox();
      return {
        ok: true,
        message: `Odgovor još nije otišao (${result.error}) Ostaje u redu, a sledeći pokušaj je ${formatDateTime(result.retryAt)}.`,
      };
    }
    if (!result.ok) return { ok: false, error: result.error };
  } else {
    const { data: account } = await supabase
      .from("email_accounts")
      .select("*")
      .eq("id", message.account_id)
      .maybeSingle();
    if (!account) return { ok: false, error: "Nalog više ne postoji." };
    if (account.status === "broken") {
      return {
        ok: false,
        error: "Veza sa nalogom je prekinuta — poveži ga ponovo.",
      };
    }

    let body = html;
    if (account.signature?.trim()) body = `${body}<br><br>${account.signature}`;
    const stored = await storeInlineImages(supabase, body);
    if (!stored.ok)
      return { ok: false, error: "Slike nisu mogle da se sačuvaju." };

    const restored = await restoreInlineImages(supabase, stored.html);
    const { html: mimeHtml, images } = extractInlineImages(restored);

    const references = [original?.message_id, message.message_id].filter(
      (v): v is string => !!v,
    );

    const result = await sendFromAccount(account, {
      to: message.from_email,
      cc: [],
      bcc: [],
      subject,
      bodyText: htmlToText(mimeHtml),
      bodyHtml: mimeHtml,
      inlineImages: images,
      inReplyTo: message.message_id,
      references: references.length ? references.join(" ") : null,
      gmailThreadId:
        account.provider === "gmail" ? message.gmail_thread_id : null,
    });

    if (!result.ok) {
      return {
        ok: false,
        error:
          result.kind === "rate" || result.kind === "temporary"
            ? `${result.error} Poruka nije poslata; pokušaj ponovo za nekoliko minuta. Tekst je ostao u polju.`
            : `Slanje nije uspelo: ${result.error}`,
      };
    }

    const now = new Date().toISOString();
    await supabase.from("emails").insert({
      project_id: message.project_id,
      contact_id: message.contact_id,
      user_id: me.id,
      to_email: message.from_email,
      subject,
      body: stored.html,
      status: "sent",
      scheduled_at: now,
      sent_at: now,
      account_id: account.id,
      campaign_id: message.campaign_id,
      reply_to_email_id: message.email_id,
      message_id: result.messageId,
      gmail_message_id: result.providerMessageId ?? null,
      gmail_thread_id: result.threadId ?? message.gmail_thread_id,
    });

    if (message.contact_id) {
      await supabase.from("interactions").insert({
        project_id: message.project_id,
        contact_id: message.contact_id,
        user_id: me.id,
        type: "email",
        notes: `Poslat mejl: „${subject}” (odgovor iz Inbox-a, sa ${account.email})`,
      });
    }
  }

  await supabase.from("inbox_messages").update({ is_read: true }).eq("id", id);

  revalidateInbox();
  if (message.contact_id) revalidatePath(`/contacts/${message.contact_id}`);
  return { ok: true, message: "Odgovor je poslat." };
}
