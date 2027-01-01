"use client";

import { ContactLink } from "@/components/contact-link";
import { useProgress } from "@/lib/progress";
import { Spinner } from "@/components/ui/spinner";
import { DiscardDialog } from "@/components/discard-dialog";
import { BlockedNotice } from "@/components/email/blocked-notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FollowUpScheduler } from "@/components/inbox/follow-up-scheduler";
import { StatusBadge } from "@/components/status-badge";
import {
  markInboxRead,
  replyToInboxMessage,
  setInboxContactStatus,
  setInboxLabel,
} from "@/lib/actions/inbox";
import type { LeadFollowUp } from "@/lib/campaigns/lead-schedule";
import {
  INBOX_KIND_LABELS,
  INBOX_LABEL_LABELS,
  INBOX_LABELS,
} from "@/lib/campaigns/constants";
import { COMMUNICATION_STATUSES } from "@/lib/constants";
import type {
  BlocklistRow,
  CommunicationStatus,
  InboxKind,
  InboxLabel,
} from "@/lib/database.types";
import { formatDateTime } from "@/lib/dates";
import { isEmptyHtml } from "@/lib/email/html";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { cn } from "@/lib/utils";
import {
  ArrowLeftIcon,
  ExternalLinkIcon,
  MailIcon,
  ReplyIcon,
} from "lucide-react";
import { refreshNotifications } from "@/components/notifications/notifications-provider";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

export type InboxDetailMessage = {
  id: number;
  fromEmail: string;
  fromName: string | null;
  toEmail: string | null;
  subject: string | null;
  receivedAt: string;
  kind: InboxKind;
  label: InboxLabel | null;
  isRead: boolean;
  contactId: number | null;
  contactName: string | null;
  company: string | null;
  // Aktuelan status kontakta u CRM-u (null = još nije upisan)
  contactStatus: CommunicationStatus | null;
  campaignId: number | null;
  campaignName: string | null;
  gmailUrl: string | null;
  // Adresa pošiljaoca je na listi blokiranih (null = nije)
  blocked: { reason: BlocklistRow["reason"]; since: string } | null;
};

export type ThreadItem = {
  key: string;
  direction: "in" | "out";
  at: string;
  subject: string | null;
  text: string;
  html: string | null;
  step: number | null;
  current: boolean;
};

const NO_LABEL = "__none";

export function InboxDetail({
  message,
  thread,
  canReply,
  replyNote,
  followUp = null,
  backHref,
  nextHref = null,
  prevHref = null,
}: {
  message: InboxDetailMessage;
  thread: ThreadItem[];
  canReply: boolean;
  replyNote: string | null;
  followUp?: LeadFollowUp | null;
  backHref: string;
  nextHref?: string | null;
  prevHref?: string | null;
}) {
  const router = useRouter();
  const [label, setLabel] = useState<InboxLabel | null>(message.label);
  const [contactStatus, setContactStatus] = useState(message.contactStatus);

  // Oznaka "Nije zainteresovan" na serveru menja i status — posle osvežavanja
  // padajući meni mora da prikaže novu vrednost
  useEffect(() => {
    setContactStatus(message.contactStatus);
  }, [message.contactStatus]);
  const [replying, setReplying] = useState(false);
  const [body, setBody] = useState("");
  const [allowBlocked, setAllowBlocked] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const hasDraft = replying && !isEmptyHtml(body);
  useUnsavedChanges(hasDraft);
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);

  // Otvorena poruka se označava kao pročitana
  useEffect(() => {
    if (message.isRead) return;
    markInboxRead([message.id], true).then(() => {
      router.refresh();
      refreshNotifications();
    });
  }, [message.id, message.isRead, router]);

  const changeLabel = (value: string) => {
    const next = value === NO_LABEL ? null : (value as InboxLabel);
    setLabel(next);
    startTransition(async () => {
      const result = await setInboxLabel(message.id, next);
      if (result.ok) {
        toast.success(
          next === "interested"
            ? "Sačuvano — kontakt je označen kao zainteresovan."
            : next === "not_interested"
              ? "Sačuvano — kontakt je dobio status „Odbijeno”."
              : (result.message ?? "Sačuvano."),
        );
        router.refresh();
      } else {
        setLabel(message.label);
        toast.error(result.error);
      }
    });
  };

  const changeContactStatus = (value: string) => {
    const next = value as CommunicationStatus;
    const previous = contactStatus;
    setContactStatus(next);
    startTransition(async () => {
      const result = await setInboxContactStatus(message.id, next);
      if (result.ok) {
        toast.success(result.message ?? "Status je izmenjen.");
        router.refresh();
      } else {
        setContactStatus(previous);
        toast.error(result.error);
      }
    });
  };

  const markUnread = () =>
    startTransition(async () => {
      const result = await markInboxRead([message.id], false);
      if (result.ok) {
        refreshNotifications();
        router.push(backHref);
      } else toast.error(result.error);
    });

  const canReplyHere = canReply && message.kind !== "bounce";

  // Prečice kao u Gmail-u: j/k sledeća/prethodna, r odgovor, u nepročitano,
  // Esc nazad na listu. Ne rade dok se kuca u polje.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
          target.closest("[role=dialog],[role=listbox],[role=menu]"))
      ) {
        return;
      }
      // Prečica ne sme da odbaci započet odgovor
      if (hasDraft && event.key !== "r") return;
      if (event.key === "j" && nextHref) router.push(nextHref);
      else if (event.key === "k" && prevHref) router.push(prevHref);
      else if (event.key === "r" && canReplyHere) setReplying(true);
      else if (event.key === "u") markUnread();
      else if (event.key === "Escape") router.push(backHref);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const sendReply = () => {
    if (isEmptyHtml(body)) {
      toast.error("Napiši poruku.");
      return;
    }
    startTransition(async () => {
      const result = await replyToInboxMessage(message.id, body, allowBlocked);
      if (result.ok) {
        toast.success(result.message);
        setBody("");
        setReplying(false);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  };

  return (
    <article className="space-y-4 rounded-md border p-3 sm:p-4">
      <Link
        href={backHref}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground md:hidden"
      >
        <ArrowLeftIcon className="size-4" />
        Nazad na listu
      </Link>

      <header className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="min-w-0 text-lg font-semibold break-words">
            {message.subject || "(bez naslova)"}
          </h2>
          {message.kind !== "reply" && (
            <Badge
              variant={message.kind === "bounce" ? "destructive" : "secondary"}
            >
              {INBOX_KIND_LABELS[message.kind]}
            </Badge>
          )}
        </div>
        <dl className="grid gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">Od</dt>
          <dd className="min-w-0 break-words">
            {message.fromName
              ? `${message.fromName} <${message.fromEmail}>`
              : message.fromEmail}
          </dd>
          {message.toEmail && (
            <>
              <dt className="text-muted-foreground">Na nalog</dt>
              <dd className="min-w-0 break-words">{message.toEmail}</dd>
            </>
          )}
          {message.contactId && (
            <>
              <dt className="text-muted-foreground">Kontakt</dt>
              <dd className="min-w-0">
                <ContactLink
                  contactId={message.contactId}
                  className="hover:underline"
                >
                  {[message.contactName, message.company]
                    .filter(Boolean)
                    .join(" · ") || "Otvori kontakt"}
                </ContactLink>
              </dd>
              <dt className="self-center text-muted-foreground">Status</dt>
              <dd>
                <Select
                  value={contactStatus ?? "Nije kontaktiran"}
                  onValueChange={changeContactStatus}
                  disabled={isPending}
                >
                  <SelectTrigger size="sm" aria-label="Status kontakta">
                    <SelectValue>
                      <StatusBadge status={contactStatus} />
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {COMMUNICATION_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>
                        <StatusBadge status={status} />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </dd>
            </>
          )}
          {message.campaignId && (
            <>
              <dt className="text-muted-foreground">Kampanja</dt>
              <dd className="min-w-0">
                <Link
                  href={`/kampanje/${message.campaignId}`}
                  className="hover:underline"
                >
                  {message.campaignName ?? `Kampanja #${message.campaignId}`}
                </Link>
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">Primljeno</dt>
          <dd className="tabular-nums">{formatDateTime(message.receivedAt)}</dd>
        </dl>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Select
            value={label ?? NO_LABEL}
            onValueChange={changeLabel}
            disabled={isPending}
          >
            <SelectTrigger className="w-48" aria-label="Oznaka odgovora">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_LABEL}>Bez oznake</SelectItem>
              {INBOX_LABELS.map((l) => (
                <SelectItem key={l} value={l}>
                  {INBOX_LABEL_LABELS[l]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {canReplyHere && !replying && (
            <Button
              size="sm"
              onClick={() => setReplying(true)}
              aria-keyshortcuts="R"
            >
              <ReplyIcon />
              Odgovori
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={markUnread}
            disabled={isPending}
          >
            <MailIcon />
            Označi kao nepročitano
          </Button>
          {message.gmailUrl && (
            <Button size="sm" variant="ghost" asChild>
              <a
                href={message.gmailUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLinkIcon />
                Otvori u Gmail-u
              </a>
            </Button>
          )}
        </div>
        {replyNote && (
          <p className="text-xs text-muted-foreground">{replyNote}</p>
        )}
        <p className="hidden text-xs text-muted-foreground md:block">
          Prečice: <kbd className="font-mono">j</kbd>/
          <kbd className="font-mono">k</kbd> sledeća/prethodna ·{" "}
          <kbd className="font-mono">r</kbd> odgovori ·{" "}
          <kbd className="font-mono">u</kbd> nepročitano ·{" "}
          <kbd className="font-mono">Esc</kbd> lista
        </p>
      </header>

      {followUp && message.kind !== "bounce" && (
        <FollowUpScheduler
          messageId={message.id}
          followUp={followUp}
          highlight={message.kind === "auto_reply"}
        />
      )}

      {replying && (
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm text-muted-foreground">
            Odgovor ide sa {message.toEmail ?? "istog naloga"} u istu nit.
          </p>
          {message.blocked && (
            <BlockedNotice
              reason={message.blocked.reason}
              since={message.blocked.since}
              confirmed={allowBlocked}
              onConfirm={setAllowBlocked}
            />
          )}
          <RichTextEditor
            defaultValue=""
            onChange={setBody}
            ariaLabel="Tekst odgovora"
            placeholder="Tekst odgovora…"
            minHeight="8rem"
          />
          <div className="flex gap-2">
            <Button
              onClick={sendReply}
              disabled={
                isPending || (message.blocked !== null && !allowBlocked)
              }
            >
              {isPending && <Spinner data-icon="inline-start" />}
              {isPending ? "Slanje…" : "Pošalji"}
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                hasDraft ? setDiscarding(true) : setReplying(false)
              }
              disabled={isPending}
            >
              Otkaži
            </Button>
          </div>
          <DiscardDialog
            open={discarding}
            title="Odbaciti odgovor?"
            description="Odgovor nije poslat. Ako ga odbaciš, tekst je izgubljen."
            onCancel={() => setDiscarding(false)}
            onConfirm={() => {
              setDiscarding(false);
              setBody("");
              setReplying(false);
            }}
          />
        </div>
      )}

      <ol className="space-y-3" aria-label="Prepiska">
        {thread.map((item) => (
          <ThreadEntry key={item.key} item={item} />
        ))}
      </ol>
    </article>
  );
}

function ThreadEntry({ item }: { item: ThreadItem }) {
  const [expanded, setExpanded] = useState(item.current);
  const [showHtml, setShowHtml] = useState(false);
  const outgoing = item.direction === "out";
  const text = item.text.trim();

  return (
    <li
      className={cn(
        "rounded-md border p-3 text-sm",
        outgoing ? "bg-muted/40 sm:ms-8" : "sm:me-8",
        item.current && "ring-2 ring-primary/40",
      )}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-2 py-1 text-left"
        aria-expanded={expanded}
      >
        <span className="font-medium">
          {outgoing
            ? item.step
              ? `Poslato · korak ${item.step}`
              : "Poslato"
            : "Primljeno"}
        </span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {expanded ? "" : text.slice(0, 140)}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {item.at ? formatDateTime(item.at) : ""}
        </span>
      </button>

      {expanded && (
        <div className="mt-2 space-y-2">
          {showHtml && item.html ? (
            // Tuđi HTML ide u izolovan okvir: bez skripti, formi i pristupa stranici
            <iframe
              title="Originalni prikaz poruke"
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              referrerPolicy="no-referrer"
              srcDoc={`<base target="_blank"><meta charset="utf-8">${item.html}`}
              className="h-[60svh] w-full rounded border bg-white"
            />
          ) : (
            <p className="break-words whitespace-pre-wrap">
              {text || "(prazna poruka)"}
            </p>
          )}
          {item.html && !outgoing && (
            <button
              type="button"
              onClick={() => setShowHtml((v) => !v)}
              className="text-xs text-muted-foreground underline"
            >
              {showHtml ? "Prikaži kao tekst" : "Prikaži originalni izgled"}
            </button>
          )}
        </div>
      )}
    </li>
  );
}
