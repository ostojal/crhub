import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  INBOX_LABEL_LABELS,
  LEAD_STATUS_LABELS,
  LEAD_STATUSES,
} from "@/lib/campaigns/constants";
import type { CampaignForecast } from "@/lib/campaigns/forecast";
import type { InboxKind, LeadStatus } from "@/lib/database.types";
import { formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";
import Link from "next/link";

type EmailStat = {
  step: number;
  variant: number;
  accountId: number | null;
  opened: boolean;
  clicked: boolean;
  replied: boolean;
  bounced: boolean;
  sentAt: string | null;
};

type Totals = {
  sent: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
};

function totals(emails: EmailStat[]): Totals {
  return emails.reduce(
    (acc, e) => ({
      sent: acc.sent + 1,
      opened: acc.opened + (e.opened ? 1 : 0),
      clicked: acc.clicked + (e.clicked ? 1 : 0),
      replied: acc.replied + (e.replied ? 1 : 0),
      bounced: acc.bounced + (e.bounced ? 1 : 0),
    }),
    { sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0 },
  );
}

function rate(part: number, whole: number): string {
  if (whole === 0) return "—";
  return `${Math.round((part / whole) * 1000) / 10}%`;
}

const VARIANT_LETTERS = "ABCDE";

// "za 3 min", "danas u 14:35", "sutra u 09:00", "pon 15.12. u 09:00" — u
// vremenskoj zoni kampanje
function describeSendTime(iso: string, timeZone: string): string {
  const at = new Date(iso);
  const minutes = Math.round((at.getTime() - Date.now()) / 60_000);
  if (minutes <= 1) return "za manje od minuta";
  if (minutes < 60) return `za ${minutes} min`;

  const dayOf = (date: Date) => date.toLocaleDateString("en-CA", { timeZone });
  const time = at.toLocaleTimeString("sr-Latn-RS", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
  if (dayOf(at) === dayOf(new Date())) return `danas u ${time}`;
  if (dayOf(at) === dayOf(new Date(Date.now() + 86_400_000))) {
    return `sutra u ${time}`;
  }
  const date = at.toLocaleDateString("sr-Latn-RS", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "numeric",
  });
  return `${date} u ${time}`;
}

function stepName(step: number): string {
  return step === 1 ? "Prvi mejl" : `Follow up ${step - 1}`;
}

function NextEmailsCard({
  forecast,
  timeZone,
}: {
  forecast: CampaignForecast;
  timeZone: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sledeći mejlovi</CardTitle>
      </CardHeader>
      <CardContent>
        {forecast.items.length > 0 && (
          <ul className="divide-y text-sm md:hidden">
            {forecast.items.map((item, index) => (
              <li key={item.leadId} className="py-2 first:pt-0">
                <p className={cn(index === 0 && "font-medium")}>
                  {describeSendTime(item.at, timeZone)} · {stepName(item.step)}
                </p>
                <p className="break-words">
                  {item.name ? `${item.name}, ${item.email}` : item.email}
                </p>
                <p className="text-xs break-all text-muted-foreground">
                  sa {item.accountEmail}
                </p>
              </li>
            ))}
          </ul>
        )}
        {forecast.items.length > 0 && (
          <Table className="max-md:hidden">
            <TableHeader>
              <TableRow>
                <TableHead>Kada</TableHead>
                <TableHead>Kome</TableHead>
                <TableHead>Korak</TableHead>
                <TableHead>Sa adrese</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {forecast.items.map((item, index) => (
                <TableRow key={item.leadId}>
                  <TableCell
                    className={cn(
                      "whitespace-nowrap",
                      index === 0 && "font-medium",
                    )}
                  >
                    {describeSendTime(item.at, timeZone)}
                  </TableCell>
                  <TableCell className="max-w-64">
                    {item.name && (
                      <span className="block truncate">{item.name}</span>
                    )}
                    <span
                      className={cn(
                        "block truncate",
                        item.name && "text-xs text-muted-foreground",
                      )}
                    >
                      {item.email}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {stepName(item.step)}
                  </TableCell>
                  <TableCell className="max-w-64 truncate">
                    {item.accountEmail}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {forecast.note && (
          <p className="text-sm text-muted-foreground">{forecast.note}</p>
        )}
        {forecast.items.length > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            Okvirno — razmak između mejlova je nasumičan, a nalozi koje dele
            druge kampanje mogu da pomere redosled.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export function CampaignOverview({
  timeZone,
  trackOpens,
  trackClicks,
  forecast,
  totalLeads,
  contactedLeads,
  repliedLeads,
  leadCounts,
  emails,
  steps,
  accountNames,
  replies,
}: {
  // Vremenska zona kampanje — "danas" se računa u njoj, ne u UTC-u servera
  timeZone: string;
  trackOpens: boolean;
  trackClicks: boolean;
  forecast: CampaignForecast;
  totalLeads: number;
  contactedLeads: number;
  repliedLeads: number;
  leadCounts: Partial<Record<LeadStatus, number>>;
  emails: EmailStat[];
  steps: { position: number; variants: number }[];
  accountNames: Record<number, string>;
  replies: {
    id: number;
    from_email: string;
    from_name: string | null;
    subject: string | null;
    snippet: string | null;
    kind: InboxKind;
    received_at: string;
  }[];
}) {
  const all = totals(emails);
  const dayOf = (date: Date) => date.toLocaleDateString("en-CA", { timeZone });
  const today = dayOf(new Date());
  const sentToday = emails.filter(
    (e) => e.sentAt && dayOf(new Date(e.sentAt)) === today,
  ).length;

  const tiles = [
    {
      label: "Leadovi",
      value: totalLeads,
      note: `${contactedLeads} kontaktirano`,
    },
    { label: "Poslato mejlova", value: all.sent, note: `${sentToday} danas` },
    ...(trackOpens
      ? [
          {
            label: "Otvoreno",
            value: all.opened,
            note: rate(all.opened, all.sent),
          },
        ]
      : []),
    ...(trackClicks
      ? [
          {
            label: "Klikovi",
            value: all.clicked,
            note: rate(all.clicked, all.sent),
          },
        ]
      : []),
    {
      label: "Odgovorili",
      value: repliedLeads,
      note: `${rate(repliedLeads, contactedLeads)} kontaktiranih`,
    },
    {
      label: "Neisporučeno",
      value: leadCounts.bounced ?? 0,
      note: rate(leadCounts.bounced ?? 0, contactedLeads),
    },
  ];

  const stepRows = steps.flatMap((step) => {
    const stepEmails = emails.filter((e) => e.step === step.position);
    const rows = [
      {
        key: `${step.position}`,
        label: `Korak ${step.position}`,
        ...totals(stepEmails),
      },
    ];
    if (step.variants > 1) {
      for (let v = 0; v < step.variants; v += 1) {
        rows.push({
          key: `${step.position}-${v}`,
          label: `  varijanta ${VARIANT_LETTERS[v]}`,
          ...totals(stepEmails.filter((e) => e.variant === v)),
        });
      }
    }
    return rows;
  });

  const byAccount = new Map<number, EmailStat[]>();
  for (const e of emails) {
    if (e.accountId === null) continue;
    byAccount.set(e.accountId, [...(byAccount.get(e.accountId) ?? []), e]);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
        {tiles.map((tile) => (
          <Card key={tile.label} size="sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-normal text-muted-foreground sm:text-sm">
                {tile.label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold sm:text-3xl">{tile.value}</p>
              <p className="mt-1 text-xs text-muted-foreground">{tile.note}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <NextEmailsCard forecast={forecast} timeZone={timeZone} />

      <Card>
        <CardHeader>
          <CardTitle>Po koracima niza</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Korak</TableHead>
                <TableHead className="text-right">Poslato</TableHead>
                {trackOpens && (
                  <TableHead className="text-right">Otvoreno</TableHead>
                )}
                {trackClicks && (
                  <TableHead className="text-right">Klikovi</TableHead>
                )}
                <TableHead className="text-right">Odgovori</TableHead>
                <TableHead className="text-right">Neisporučeno</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stepRows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="text-sm whitespace-pre">
                    {row.label}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.sent}
                  </TableCell>
                  {trackOpens && (
                    <TableCell className="text-right tabular-nums">
                      {row.opened} ({rate(row.opened, row.sent)})
                    </TableCell>
                  )}
                  {trackClicks && (
                    <TableCell className="text-right tabular-nums">
                      {row.clicked} ({rate(row.clicked, row.sent)})
                    </TableCell>
                  )}
                  <TableCell className="text-right tabular-nums">
                    {row.replied} ({rate(row.replied, row.sent)})
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.bounced}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!trackOpens && (
            <p className="mt-3 text-xs text-muted-foreground">
              Praćenje otvaranja je isključeno (bolja isporučivost). Uključuje
              se u Podešavanjima.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Leadovi po statusu</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {LEAD_STATUSES.filter((s) => (leadCounts[s] ?? 0) > 0).map(
                (s) => (
                  <li key={s} className="flex justify-between gap-3">
                    <span className="text-muted-foreground">
                      {LEAD_STATUS_LABELS[s]}
                    </span>
                    <span className="tabular-nums">{leadCounts[s]}</span>
                  </li>
                ),
              )}
              {totalLeads === 0 && (
                <li className="text-muted-foreground">Još nema leadova.</li>
              )}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Po nalogu</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {[...byAccount.entries()].map(([accountId, list]) => {
                const t = totals(list);
                return (
                  <li key={accountId} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate text-muted-foreground">
                      {accountNames[accountId] ?? `Nalog #${accountId}`}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {t.sent} poslato · {t.replied} odg.
                    </span>
                  </li>
                );
              })}
              {byAccount.size === 0 && (
                <li className="text-muted-foreground">
                  Još ništa nije poslato.
                </li>
              )}
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Poslednji odgovori</CardTitle>
          <Link
            href="/inbox"
            className="text-sm text-muted-foreground hover:underline"
          >
            Otvori Inbox
          </Link>
        </CardHeader>
        <CardContent>
          {replies.length === 0 ? (
            <p className="text-sm text-muted-foreground">Još nema odgovora.</p>
          ) : (
            <ul className="divide-y">
              {replies.map((reply) => (
                <li key={reply.id} className="py-2">
                  <Link
                    href={`/inbox?m=${reply.id}`}
                    className="block hover:underline"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">
                        {reply.from_name ?? reply.from_email}
                      </span>
                      {reply.kind !== "reply" && (
                        <Badge variant="secondary">
                          {reply.kind === "bounce"
                            ? "Neisporučeno"
                            : INBOX_LABEL_LABELS.out_of_office}
                        </Badge>
                      )}
                      <span className="ms-auto text-xs text-muted-foreground">
                        {formatRelative(reply.received_at)}
                      </span>
                    </div>
                    <p className="truncate text-sm text-muted-foreground">
                      {reply.snippet ?? reply.subject}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
