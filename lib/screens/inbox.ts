import "server-only";

import type {
  InboxDetailMessage,
  ThreadItem,
} from "@/components/inbox/inbox-detail";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { INBOX_LABELS } from "@/lib/campaigns/constants";
import {
  loadLeadFollowUp,
  type LeadFollowUp,
} from "@/lib/campaigns/lead-schedule";
import { getContactStatuses } from "@/lib/contact-status";
import type { InboxLabel } from "@/lib/database.types";
import { htmlToText } from "@/lib/email/html";
import { pageParam, param, type SearchParams } from "@/lib/page-param";
import type { Project } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { escapeLike, isId, isOneOf } from "@/lib/validate";

const PAGE_SIZE = 50;
const THREAD_LIMIT = 20;

export const INBOX_VIEWS = [
  { key: "all", label: "Sve" },
  { key: "unread", label: "Nepročitano" },
  { key: "replies", label: "Odgovori" },
  { key: "auto", label: "Automatski" },
  { key: "bounces", label: "Neisporučeno" },
] as const;

type ViewKey = (typeof INBOX_VIEWS)[number]["key"];

// Spisak poruka i, kad je neka otvorena (m=), cela prepiska sa njom
export async function loadInbox(
  me: { id: number; role: string },
  project: Project,
  params: SearchParams,
) {
  const isManager = me.role === "admin" || me.role === "editor";
  const requestedView = param(params, "f");
  const view: ViewKey = INBOX_VIEWS.some((v) => v.key === requestedView)
    ? (requestedView as ViewKey)
    : "all";
  const labelParam = param(params, "label");
  const label =
    labelParam && isOneOf(labelParam, INBOX_LABELS)
      ? (labelParam as InboxLabel)
      : null;
  const campaignParam = Number(param(params, "c"));
  const campaignFilter =
    isManager && isId(campaignParam) ? campaignParam : null;
  const page = pageParam(params);
  const selectedParam = Number(param(params, "m"));
  const selectedId = isId(selectedParam) ? selectedParam : null;

  const supabase = createClient();

  let list = supabase
    .from("inbox_messages")
    .select(
      "id, from_email, from_name, subject, snippet, kind, label, is_read, received_at, campaign_id",
      { count: "exact" },
    )
    .eq("project_id", project.id)
    .order("received_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  // Korisnik vidi samo odgovore na mejlove koje je sam poslao
  if (!isManager) list = list.eq("user_id", me.id);
  if (view === "unread") list = list.eq("is_read", false);
  if (view === "replies") list = list.eq("kind", "reply");
  if (view === "auto") list = list.eq("kind", "auto_reply");
  if (view === "bounces") list = list.eq("kind", "bounce");
  if (label) list = list.eq("label", label);
  if (campaignFilter) list = list.eq("campaign_id", campaignFilter);

  let unreadQuery = supabase
    .from("inbox_messages")
    .select("id", { count: "exact", head: true })
    .eq("project_id", project.id)
    .eq("is_read", false);
  if (!isManager) unreadQuery = unreadQuery.eq("user_id", me.id);

  // Lista, brojač, kampanje i otvorena poruka se učitavaju paralelno
  const [
    { data: messages, count, error },
    { count: unread },
    { data: campaigns },
    detail,
  ] = await Promise.all([
    list,
    unreadQuery,
    isManager
      ? supabase
          .from("campaigns")
          .select("id, name")
          .eq("project_id", project.id)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as { id: number; name: string }[] }),
    selectedId ? loadInboxDetail(selectedId, me, project.id) : null,
  ]);

  return {
    isManager,
    view,
    label,
    campaignFilter,
    page,
    selectedId,
    messages: messages ?? [],
    total: count ?? 0,
    pageCount: Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE)),
    unread: unread ?? 0,
    campaigns: campaigns ?? [],
    error,
    detail,
  };
}

export async function loadInboxDetail(
  id: number,
  me: { id: number; role: string },
  projectId: number,
): Promise<{
  message: InboxDetailMessage;
  thread: ThreadItem[];
  canReply: boolean;
  replyNote: string | null;
  followUp: LeadFollowUp | null;
} | null> {
  const supabase = createClient();
  const { data: message } = await supabase
    .from("inbox_messages")
    .select("*, campaigns(name)")
    .eq("id", id)
    .maybeSingle();

  if (!message || message.project_id !== projectId) return null;
  const isManager = me.role === "admin" || me.role === "editor";
  if (!isManager && message.user_id !== me.id) return null;

  // Cela prepiska sa ovom adresom preko istog naloga (ili ličnog Gmail-a)
  let outgoing = supabase
    .from("emails")
    .select("id, subject, body, sent_at, campaign_step")
    .eq("project_id", projectId)
    .eq("status", "sent")
    .ilike("to_email", escapeLike(message.from_email))
    .order("sent_at", { ascending: false })
    .limit(THREAD_LIMIT);
  let incoming = supabase
    .from("inbox_messages")
    .select("id, subject, body_text, body_html, snippet, received_at, kind")
    .eq("project_id", projectId)
    .eq("from_email", message.from_email)
    .order("received_at", { ascending: false })
    .limit(THREAD_LIMIT);

  if (message.account_id !== null) {
    outgoing = outgoing.eq("account_id", message.account_id);
    incoming = incoming.eq("account_id", message.account_id);
  } else {
    outgoing = outgoing
      .is("account_id", null)
      .eq("user_id", message.user_id ?? -1);
    incoming = incoming
      .is("account_id", null)
      .eq("user_id", message.user_id ?? -1);
  }

  const [
    { data: sent },
    { data: received },
    { data: contact },
    { data: account },
    statuses,
    blocked,
    followUp,
  ] = await Promise.all([
    outgoing,
    incoming,
    message.contact_id
      ? supabase
          .from("contacts")
          .select("id, first_name, last_name, company")
          .eq("id", message.contact_id)
          .is("deleted_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    message.account_id
      ? supabase
          .from("email_accounts")
          .select("email, provider, status")
          .eq("id", message.account_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    getContactStatuses(
      supabase,
      projectId,
      message.contact_id ? [message.contact_id] : [],
    ),
    findBlocked(supabase, [message.from_email]),
    // Zakazivanje follow up-a iz poruke (raspored kampanje menja admin/urednik)
    isManager && message.campaign_lead_id
      ? loadLeadFollowUp(supabase, message.campaign_lead_id)
      : null,
  ]);

  const thread: ThreadItem[] = [
    ...(sent ?? []).map((email) => ({
      key: `out-${email.id}`,
      direction: "out" as const,
      at: email.sent_at ?? "",
      subject: email.subject,
      text: htmlToText(email.body ?? ""),
      html: null,
      step: email.campaign_step,
      current: false,
    })),
    ...(received ?? []).map((m) => ({
      key: `in-${m.id}`,
      direction: "in" as const,
      at: m.received_at,
      subject: m.subject,
      text: m.body_text ?? m.snippet ?? "",
      html: m.body_html,
      step: null,
      current: m.id === message.id,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  let canReply = true;
  let replyNote: string | null = null;
  if (message.account_id === null) {
    if (message.user_id !== me.id) {
      canReply = false;
      replyNote =
        "Na ovaj mejl odgovara osoba koja ga je poslala (sa svog Gmail-a).";
    }
  } else if (!account) {
    canReply = false;
    replyNote = "Nalog sa kog je mejl poslat više nije povezan.";
  } else if (account.status === "broken") {
    canReply = false;
    replyNote =
      "Veza sa nalogom je prekinuta — poveži ga ponovo u Email nalozima.";
  }

  const gmailAddress =
    account?.provider === "gmail"
      ? account.email
      : message.account_id === null
        ? message.to_email
        : null;

  return {
    message: {
      id: message.id,
      fromEmail: message.from_email,
      fromName: message.from_name,
      toEmail: account?.email ?? message.to_email,
      subject: message.subject,
      receivedAt: message.received_at,
      kind: message.kind,
      label: message.label,
      isRead: message.is_read,
      // Kontakt iz korpe se ne nudi: link bi vodio na praznu stranu
      contactId: contact?.id ?? null,
      contactName: contact
        ? [contact.first_name, contact.last_name].filter(Boolean).join(" ") ||
          null
        : null,
      company: contact?.company ?? null,
      contactStatus: message.contact_id
        ? (statuses.get(message.contact_id)?.communication_status ?? null)
        : null,
      campaignId: message.campaign_id,
      campaignName: message.campaigns?.name ?? null,
      blocked: [...blocked.values()][0] ?? null,
      gmailUrl:
        gmailAddress && message.gmail_thread_id
          ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(gmailAddress)}#all/${message.gmail_thread_id}`
          : null,
    },
    thread,
    canReply,
    replyNote,
    followUp,
  };
}
