import { CampaignsNav } from "@/components/campaigns/campaigns-nav";
import {
  InboxDetail,
  type InboxDetailMessage,
  type ThreadItem,
} from "@/components/inbox/inbox-detail";
import { InboxFilters } from "@/components/inbox/inbox-filters";
import { InboxShortcuts } from "@/components/inbox/inbox-shortcuts";
import { LinkPending } from "@/components/link-pending";
import { PageRefresh } from "@/components/page-refresh";
import { Badge } from "@/components/ui/badge";
import {
  INBOX_KIND_LABELS,
  INBOX_LABEL_LABELS,
  INBOX_LABELS,
} from "@/lib/campaigns/constants";
import {
  loadLeadFollowUp,
  type LeadFollowUp,
} from "@/lib/campaigns/lead-schedule";
import { findBlocked } from "@/lib/campaigns/blocklist";
import { requireRole } from "@/lib/dal";
import { formatDate, formatTime, isoDay } from "@/lib/dates";
import type { InboxLabel } from "@/lib/database.types";
import { htmlToText } from "@/lib/email/html";
import { getContactStatuses } from "@/lib/contact-status";
import { pageParam } from "@/lib/page-param";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { escapeLike, isId, isOneOf } from "@/lib/validate";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

const PAGE_SIZE = 50;
const THREAD_LIMIT = 20;

const VIEWS = [
  { key: "all", label: "Sve" },
  { key: "unread", label: "Nepročitano" },
  { key: "replies", label: "Odgovori" },
  { key: "auto", label: "Automatski" },
  { key: "bounces", label: "Neisporučeno" },
] as const;

type ViewKey = (typeof VIEWS)[number]["key"];

// Danas stigle poruke pokazuju vreme, starije datum
function receivedLabel(iso: string): string {
  return isoDay(iso) === isoDay() ? formatTime(iso) : formatDate(iso);
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireRole("admin", "editor", "user");
  const project = await requireActiveProject();
  const query = await searchParams;
  const param = (key: string) => {
    const value = query[key];
    return typeof value === "string" ? value : undefined;
  };

  const isManager = me.role === "admin" || me.role === "editor";
  const requestedView = param("f");
  const view: ViewKey = VIEWS.some((v) => v.key === requestedView)
    ? (requestedView as ViewKey)
    : "all";
  const labelParam = param("label");
  const label =
    labelParam && isOneOf(labelParam, INBOX_LABELS)
      ? (labelParam as InboxLabel)
      : null;
  const campaignParam = Number(param("c"));
  const campaignFilter =
    isManager && isId(campaignParam) ? campaignParam : null;
  const page = pageParam(query);
  const selectedParam = Number(param("m"));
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
    selectedId ? loadDetail(selectedId, me, project.id) : null,
  ]);

  const campaignNames = new Map((campaigns ?? []).map((c) => [c.id, c.name]));
  const total = count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const href = (params: Record<string, string | number | null>) => {
    const current: Record<string, string | null> = {
      f: view === "all" ? null : view,
      label,
      c: campaignFilter ? String(campaignFilter) : null,
      page: page > 1 ? String(page) : null,
      m: selectedId ? String(selectedId) : null,
    };
    const sp = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...current, ...params })) {
      if (value !== null && value !== "" && value !== undefined) {
        sp.set(key, String(value));
      }
    }
    const qs = sp.toString();
    return qs ? `/inbox?${qs}` : "/inbox";
  };

  // Strana van opsega (stari link, obrisane poruke) → poslednja koja postoji.
  // PostgREST za nju vraća grešku PGRST103 bez ukupnog broja.
  if (page > 1 && (error?.code === "PGRST103" || page > pageCount)) {
    redirect(href({ page: null }));
  }

  // Susedne poruke u listi, za prečice j/k
  const listIds = (messages ?? []).map((m) => m.id);
  const position = selectedId ? listIds.indexOf(selectedId) : -1;
  const neighborHref = (offset: number) => {
    const id = listIds[position + offset];
    return id ? href({ m: id }) : null;
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:py-8">
      {isManager && <CampaignsNav active="inbox" />}

      {/* Na telefonu otvorena poruka zauzima celu stranu; zaglavlje i filteri
          se vraćaju uz „Nazad na listu” */}
      <div
        className={cn(
          "mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2",
          detail && "max-md:hidden",
        )}
      >
        <div className="min-w-0">
          <h1 className="mb-1 text-xl font-semibold text-foreground">Inbox</h1>
          <p className="text-sm text-muted-foreground">
            Odgovori na kampanje i na mejlove poslate iz aplikacije. Novi stižu
            iz sandučića na svakih 5 minuta.
          </p>
        </div>
        <PageRefresh auto />
      </div>

      <div
        className={cn(
          "mb-4 flex flex-wrap items-center gap-2",
          detail && "max-md:hidden",
        )}
      >
        <nav className="flex flex-wrap gap-1.5" aria-label="Prikaz">
          {VIEWS.map((v) => (
            <Link
              key={v.key}
              href={href({
                f: v.key === "all" ? null : v.key,
                page: null,
                m: null,
              })}
              aria-current={view === v.key ? "page" : undefined}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-colors pointer-coarse:py-2",
                view === v.key
                  ? "border-primary bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {v.label}
              {v.key === "unread" && (unread ?? 0) > 0 && (
                <span className="ms-1 tabular-nums">{unread}</span>
              )}
              <LinkPending className="inline text-current" />
            </Link>
          ))}
        </nav>
        <InboxFilters
          label={label}
          campaignId={campaignFilter}
          campaigns={campaigns ?? []}
          baseHref={href({ label: null, c: null, page: null, m: null })}
        />
      </div>

      {error ? (
        <p className="text-sm text-destructive">
          Poruke nisu učitane. Osveži stranu; ako se ponovi, proveri da je u
          Supabase-u pokrenut db/campaigns.sql.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <section
            aria-label="Poruke"
            className={cn("min-w-0", detail && "hidden md:block")}
          >
            {(messages ?? []).length === 0 ? (
              <div className="rounded-md border p-8 text-center text-sm text-muted-foreground">
                {view === "all" && !label && !campaignFilter
                  ? "Još nema odgovora. Čim neko odgovori na kampanju ili na mejl poslat iz aplikacije, pojaviće se ovde."
                  : "Nema poruka za izabrani filter."}
              </div>
            ) : (
              <ul className="divide-y overflow-hidden rounded-md border">
                {(messages ?? []).map((message) => (
                  <li key={message.id}>
                    <Link
                      href={href({ m: message.id })}
                      className={cn(
                        "relative block px-3 py-2.5 transition-colors hover:bg-muted/60",
                        message.id === selectedId && "bg-muted",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        {!message.is_read && (
                          <span
                            className="size-2 shrink-0 rounded-full bg-primary"
                            aria-label="Nepročitano"
                          />
                        )}
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-sm",
                            !message.is_read && "font-semibold",
                          )}
                        >
                          {message.from_name || message.from_email}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {receivedLabel(message.received_at)}
                        </span>
                        <LinkPending className="ml-0" />
                      </div>
                      <p
                        className={cn(
                          "truncate text-sm",
                          message.is_read
                            ? "text-muted-foreground"
                            : "text-foreground",
                        )}
                      >
                        {message.subject || "(bez naslova)"}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {message.snippet}
                      </p>
                      {(message.kind !== "reply" ||
                        message.label ||
                        message.campaign_id) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {message.kind !== "reply" && (
                            <Badge
                              variant={
                                message.kind === "bounce"
                                  ? "destructive"
                                  : "secondary"
                              }
                            >
                              {INBOX_KIND_LABELS[message.kind]}
                            </Badge>
                          )}
                          {message.label &&
                            message.label !== "out_of_office" && (
                              <Badge variant="outline">
                                {INBOX_LABEL_LABELS[message.label]}
                              </Badge>
                            )}
                          {message.campaign_id &&
                            campaignNames.get(message.campaign_id) && (
                              <Badge
                                variant="outline"
                                className="max-w-full truncate font-normal"
                              >
                                {campaignNames.get(message.campaign_id)}
                              </Badge>
                            )}
                        </div>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {pageCount > 1 && (
              <div className="mt-3 flex items-center justify-between text-sm">
                {page > 1 ? (
                  <Link
                    href={href({ page: page - 1, m: null })}
                    className="inline-flex items-center gap-1 py-2 hover:underline"
                  >
                    <ChevronLeftIcon className="size-4" />
                    Novije
                    <LinkPending />
                  </Link>
                ) : (
                  <span />
                )}
                <span className="text-muted-foreground tabular-nums">
                  {page} / {pageCount}
                </span>
                {page < pageCount ? (
                  <Link
                    href={href({ page: page + 1, m: null })}
                    className="inline-flex items-center gap-1 py-2 hover:underline"
                  >
                    Starije
                    <LinkPending />
                    <ChevronRightIcon className="size-4" />
                  </Link>
                ) : (
                  <span />
                )}
              </div>
            )}
          </section>

          <section
            aria-label="Poruka"
            className={cn("min-w-0", !detail && "hidden md:block")}
          >
            {detail ? (
              <InboxDetail
                key={detail.message.id}
                message={detail.message}
                thread={detail.thread}
                canReply={detail.canReply}
                replyNote={detail.replyNote}
                followUp={detail.followUp}
                backHref={href({ m: null })}
                nextHref={position >= 0 ? neighborHref(1) : null}
                prevHref={position >= 0 ? neighborHref(-1) : null}
              />
            ) : (
              <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                <p>
                  {selectedId
                    ? "Poruka ne postoji ili nemaš pristup."
                    : "Izaberi poruku sa leve strane."}
                </p>
                <InboxShortcuts
                  firstHref={listIds[0] ? href({ m: listIds[0] }) : null}
                />
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

async function loadDetail(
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
