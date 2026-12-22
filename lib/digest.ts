import "server-only";

import { sendFromAccount } from "@/lib/campaigns/accounts";
import { appUrl } from "@/lib/campaigns/tracking";
import { zonedParts } from "@/lib/campaigns/time";
import { APP_NAME, ROLES, type Role } from "@/lib/constants";
import type { CurrentUser } from "@/lib/dal";
import type { Database } from "@/lib/database.types";
import { APP_TZ, formatIsoDay, isoDay, plural } from "@/lib/dates";
import { decryptSecret } from "@/lib/email/crypto";
import { mintAccessToken, sendGmailMessage } from "@/lib/email/google";
import { escapeHtml, htmlToText } from "@/lib/email/html";
import { buildMimeMessage } from "@/lib/email/mime";
import { getFollowUpQueue } from "@/lib/follow-up";
import { createClient } from "@/lib/supabase/server";
import { loadTasks, type TaskItem } from "@/lib/tasks";
import { isOneOf } from "@/lib/validate";
import type { SupabaseClient } from "@supabase/supabase-js";

type Client = SupabaseClient<Database>;

// Pregled stiže ujutru; ako slanje ne uspe, pokušava se do podneva
const FROM_HOUR = 7;
const UNTIL_HOUR = 12;
const LIST_MAX = 10;

type Section = { title: string; lines: string[] };

function taskLine(task: TaskItem, today: string): string {
  const who = task.contactName
    ? ` — ${escapeHtml([task.contactName, task.company].filter(Boolean).join(", "))}`
    : "";
  const late =
    task.dueDate < today
      ? ` <span style="color:#b91c1c">(rok je bio ${formatIsoDay(task.dueDate)})</span>`
      : "";
  return `${escapeHtml(task.title)}${who}${late}`;
}

async function projectSection(
  supabase: Client,
  me: CurrentUser,
  project: { id: number; name: string },
  today: string,
  weekend: boolean,
): Promise<Section | null> {
  const { open } = await loadTasks(supabase, {
    projectId: project.id,
    userId: me.id,
  });
  const due = open.filter((task) => task.dueDate <= today);
  // Vikendom samo ako je nešto zakazano baš za taj dan
  if (weekend && !due.some((task) => task.dueDate === today)) return null;

  let unreadQuery = supabase
    .from("inbox_messages")
    .select("id", { count: "exact", head: true })
    .eq("project_id", project.id)
    .eq("kind", "reply")
    .eq("is_read", false);
  if (me.role === "user") unreadQuery = unreadQuery.eq("user_id", me.id);

  const [queue, { count: unread }] = await Promise.all([
    getFollowUpQueue(me, project.id),
    unreadQuery,
  ]);

  const lines = due.slice(0, LIST_MAX).map((task) => taskLine(task, today));
  if (due.length > LIST_MAX) {
    lines.push(`…i još ${due.length - LIST_MAX} na strani Zadaci`);
  }
  const count = (n: number, one: string, few: string, many: string) =>
    `${n} ${plural(n, one, few, many)}`;
  if (queue.followUp.length > 0) {
    lines.push(
      `Za follow up: ${count(queue.followUp.length, "kontakt", "kontakta", "kontakata")}`,
    );
  }
  if (queue.call.length > 0) {
    lines.push(
      `Za poziv: ${count(queue.call.length, "kontakt", "kontakta", "kontakata")}`,
    );
  }
  if (unread) {
    lines.push(
      `Nepročitano u Inboxu: ${count(unread, "odgovor", "odgovora", "odgovora")}`,
    );
  }
  return lines.length > 0 ? { title: project.name, lines } : null;
}

function digestHtml(sections: Section[], today: string): string {
  const base = appUrl();
  const blocks = sections
    .map(
      (section) =>
        `<h2 style="font-size:16px;margin:20px 0 8px">${escapeHtml(section.title)}</h2><ul style="margin:0;padding-left:20px">${section.lines
          .map((line) => `<li style="margin:4px 0">${line}</li>`)
          .join("")}</ul>`,
    )
    .join("");
  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#1f2937"><p>Pregled za ${formatIsoDay(today)}</p>${blocks}<p style="margin-top:24px"><a href="${base}/zadaci">Otvori zadatke</a> · <a href="${base}/mejlovi">Otvori mejlove</a></p><p style="font-size:12px;color:#6b7280">Ovaj pregled si uključio/la u aplikaciji ${escapeHtml(APP_NAME)}. Isključuje se na strani Zadaci.</p></div>`;
}

// Šalje se sa ličnog Gmail naloga samom sebi. Ko ga nije povezao, dobija ga sa
// prvog ispravnog naloga za kampanje.
async function deliver(
  supabase: Client,
  me: CurrentUser,
  subject: string,
  html: string,
): Promise<boolean> {
  const text = htmlToText(html);

  const { data: token } = await supabase
    .from("google_tokens")
    .select("google_email, refresh_token_enc, status")
    .eq("user_id", me.id)
    .maybeSingle();
  if (token?.status === "active") {
    const access = await mintAccessToken(
      decryptSecret(token.refresh_token_enc),
    );
    const result = await sendGmailMessage(
      access,
      buildMimeMessage({
        from: token.google_email,
        fromName: APP_NAME,
        to: me.email,
        cc: [],
        bcc: [],
        subject,
        bodyText: text,
        bodyHtml: html,
        attachments: [],
      }),
      null,
    );
    return result.ok;
  }

  const { data: account } = await supabase
    .from("email_accounts")
    .select("*")
    .eq("status", "active")
    .order("id")
    .limit(1)
    .maybeSingle();
  if (!account) return false;
  const result = await sendFromAccount(account, {
    to: me.email,
    cc: [],
    bcc: [],
    subject,
    bodyText: text,
    bodyHtml: html,
  });
  return result.ok;
}

// Zove je cron svaki minut. Dan se "rezerviše" pre slanja, pa dva poziva u isto
// vreme ne mogu da pošalju dva pregleda.
export async function sendDueDigests(deadline: number): Promise<number> {
  const now = new Date();
  const { hour, weekday } = zonedParts(now, APP_TZ);
  if (hour < FROM_HOUR || hour >= UNTIL_HOUR) return 0;

  const today = isoDay(now);
  const supabase = createClient();
  const { data: users, error } = await supabase
    .from("users")
    .select("id, email, full_name, role, last_digest_on")
    .eq("daily_digest", true)
    .not("role", "is", null)
    .or(`last_digest_on.is.null,last_digest_on.lt.${today}`)
    .limit(50);
  if (error) throw new Error(error.message);
  if (!users?.length) return 0;

  const { data: projects } = await supabase
    .from("projects")
    .select("id, name")
    .eq("archived", false)
    .order("id");

  let sent = 0;
  for (const user of users) {
    if (Date.now() > deadline) break;
    if (!user.email || !user.role || !isOneOf(user.role, ROLES)) continue;

    let claim = supabase
      .from("users")
      .update({ last_digest_on: today })
      .eq("id", user.id);
    claim = user.last_digest_on
      ? claim.eq("last_digest_on", user.last_digest_on)
      : claim.is("last_digest_on", null);
    const { data: claimed } = await claim.select("id").maybeSingle();
    if (!claimed) continue;

    const me: CurrentUser = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role as Role,
    };

    try {
      const sections: Section[] = [];
      for (const project of projects ?? []) {
        const section = await projectSection(
          supabase,
          me,
          project,
          today,
          weekday >= 6,
        );
        if (section) sections.push(section);
      }
      // Prazan pregled se ne šalje
      if (sections.length === 0) continue;

      const ok = await deliver(
        supabase,
        me,
        `${APP_NAME}: pregled za ${formatIsoDay(today)}`,
        digestHtml(sections, today),
      );
      if (!ok) throw new Error("Mejl sa pregledom nije poslat.");
      sent += 1;
    } catch (cause) {
      console.error(`[digest] Korisnik ${user.id}:`, cause);
      // Vraća se u red; sledeći pokušaj je za minut, najkasnije do podneva
      await supabase
        .from("users")
        .update({ last_digest_on: user.last_digest_on })
        .eq("id", user.id);
    }
  }
  return sent;
}
