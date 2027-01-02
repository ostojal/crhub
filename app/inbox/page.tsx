import type { SearchParams } from "@/lib/page-param";
import { INBOX_VIEWS, loadInbox } from "@/lib/screens/inbox";
import { CampaignsNav } from "@/components/campaigns/campaigns-nav";
import { InboxDetail } from "@/components/inbox/inbox-detail";
import { InboxFilters } from "@/components/inbox/inbox-filters";
import { InboxShortcuts } from "@/components/inbox/inbox-shortcuts";
import { LinkPending } from "@/components/link-pending";
import { PageRefresh } from "@/components/page-refresh";
import { Badge } from "@/components/ui/badge";
import {
  INBOX_KIND_LABELS,
  INBOX_LABEL_LABELS,
} from "@/lib/campaigns/constants";
import { requireRole } from "@/lib/dal";
import { formatDate, formatTime, isoDay } from "@/lib/dates";
import { requireActiveProject } from "@/lib/projects";
import { cn } from "@/lib/utils";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

// Danas stigle poruke pokazuju vreme, starije datum
function receivedLabel(iso: string): string {
  return isoDay(iso) === isoDay() ? formatTime(iso) : formatDate(iso);
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const me = await requireRole("admin", "editor", "user");
  const project = await requireActiveProject();
  const {
    isManager,
    view,
    label,
    campaignFilter,
    page,
    selectedId,
    messages,
    pageCount,
    unread,
    campaigns,
    error,
    detail,
  } = await loadInbox(me, project, await searchParams);

  const campaignNames = new Map(campaigns.map((c) => [c.id, c.name]));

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
  const listIds = messages.map((m) => m.id);
  const position = selectedId ? listIds.indexOf(selectedId) : -1;
  const neighborHref = (offset: number) => {
    const id = listIds[position + offset];
    return id ? href({ m: id }) : null;
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:py-8">
      {isManager && <CampaignsNav active="inbox" role={me.role} />}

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
          {INBOX_VIEWS.map((v) => (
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
              {v.key === "unread" && unread > 0 && (
                <span className="ms-1 tabular-nums">{unread}</span>
              )}
              <LinkPending className="inline text-current" />
            </Link>
          ))}
        </nav>
        <InboxFilters
          label={label}
          campaignId={campaignFilter}
          campaigns={campaigns}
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
            {messages.length === 0 ? (
              <div className="rounded-md border p-8 text-center text-sm text-muted-foreground">
                {view === "all" && !label && !campaignFilter
                  ? "Još nema odgovora. Čim neko odgovori na kampanju ili na mejl poslat iz aplikacije, pojaviće se ovde."
                  : "Nema poruka za izabrani filter."}
              </div>
            ) : (
              <ul className="divide-y overflow-hidden rounded-md border">
                {messages.map((message) => (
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
