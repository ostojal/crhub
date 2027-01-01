"use client";

import { ContactLink } from "@/components/contact-link";
import { CsvColumnSample } from "@/components/csv-column-sample";
import { useProgress } from "@/lib/progress";
import { Spinner } from "@/components/ui/spinner";
import {
  LeadTermDialog,
  type TermTarget,
} from "@/components/campaigns/lead-term-dialog";
import { LeadStatusBadge } from "@/components/campaigns/status-badges";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MobileCard, MobileField } from "@/components/ui/mobile-list";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  addContactsToCampaign,
  countContactsForCampaign,
  getCampaignLeadIds,
  importCampaignLeads,
  updateCampaignLeads,
  type ContactFilter,
  type ImportLeadRow,
  type LeadAction,
} from "@/lib/actions/campaigns";
import {
  LEAD_STATUS_LABELS,
  LEAD_STATUSES,
  MAX_IMPORT_ROWS,
} from "@/lib/campaigns/constants";
import {
  guessEmailColumn,
  guessMapping,
  LEAD_FIELDS,
  parseCsv,
  type LeadFieldKey,
} from "@/lib/campaigns/csv";
import { hasTerm, termLabel } from "@/lib/campaigns/lead-term";
import { normalizeFieldKey } from "@/lib/campaigns/render";
import { zonedIsoDay, type SendWindow } from "@/lib/campaigns/time";
import { setContactSalutation } from "@/lib/actions/contacts";
import {
  fullSalutation,
  vocativeOf,
  type Gender,
} from "@/lib/email/salutation";
import type { LeadStatus } from "@/lib/database.types";
import { LinkPending } from "@/components/link-pending";
import { SelectionBar } from "@/components/selection-bar";
import { useRowSelect, withSelection } from "@/lib/use-row-select";
import { cn } from "@/lib/utils";
import { formatDateTime, formatRelative, plural } from "@/lib/dates";
import {
  CalendarClockIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FileUpIcon,
  PencilIcon,
  SearchIcon,
  UserPlusIcon,
} from "lucide-react";
import Link from "next/link";
import {
  FULL_NAME_FIELDS,
  isFullNameField,
  isSameImportField,
  splitFullName,
  withFullNameColumn,
  type FullNameField,
} from "@/lib/person-name";
import { readCsvFile } from "@/lib/read-csv-file";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { toast } from "sonner";

export type LeadItem = {
  id: number;
  email: string;
  status: LeadStatus;
  nextStep: number;
  nextSendAt: string | null;
  lastSentAt: string | null;
  repliedAt: string | null;
  lastError: string | null;
  contactId: number;
  name: string | null;
  company: string | null;
  account: string | null;
  firstName: string | null;
  gender: string | null;
  vocative: string | null;
  // Termin slanja (lib/campaigns/lead-term.ts)
  send_from: string | null;
  send_until: string | null;
  send_any_day: boolean;
};

type Option = { value: string; label: string };

const ACTION_LABELS: Record<LeadAction, string> = {
  pause: "Pauziraj",
  resume: "Nastavi",
  restart: "Kreni ispočetka",
  remove: "Ukloni iz kampanje",
};

// Kome termin može da se dodeli: niz nije završen i lead nije odgovorio,
// odjavio se ili neisporučiv
function canSchedule(lead: LeadItem, stepCount: number): boolean {
  return (
    lead.nextStep <= stepCount &&
    !["replied", "bounced", "unsubscribed"].includes(lead.status)
  );
}

function nextSendLabel(lead: LeadItem): string {
  if (lead.status !== "active" || !lead.nextSendAt) return "—";
  const at = new Date(lead.nextSendAt);
  return at.getTime() <= Date.now() ? "u sledećem krugu" : formatRelative(at);
}

// Koliko redova CSV-a ide u jedan poziv servera (limit tela zahteva je 1 MB)
const IMPORT_CHUNK = 500;

export function LeadsSection({
  campaignId,
  leads,
  total,
  counts,
  stepCount,
  page,
  pageSize,
  statusFilter,
  search,
  categories,
  contactStatuses,
  sendWindow,
}: {
  campaignId: number;
  leads: LeadItem[];
  total: number;
  counts: Partial<Record<LeadStatus, number>>;
  stepCount: number;
  page: number;
  pageSize: number;
  statusFilter: LeadStatus | null;
  search: string;
  categories: Option[];
  contactStatuses: string[];
  sendWindow: SendWindow;
}) {
  const router = useRouter();
  const [termFor, setTermFor] = useState<TermTarget | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [dialog, setDialog] = useState<"contacts" | "csv" | null>(null);
  const [salutationFor, setSalutationFor] = useState<LeadItem | null>(null);
  const [query, setQuery] = useState(search);
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);

  const allCount = LEAD_STATUSES.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const href = (params: {
    status?: LeadStatus | null;
    q?: string;
    page?: number;
  }) => {
    const sp = new URLSearchParams({ tab: "leadovi" });
    const status = params.status === undefined ? statusFilter : params.status;
    const q = params.q === undefined ? search : params.q;
    if (status) sp.set("status", status);
    if (q) sp.set("q", q);
    if (params.page && params.page > 1) sp.set("page", String(params.page));
    return `/kampanje/${campaignId}?${sp.toString()}`;
  };

  // Izbor je po ID-u leada i ostaje kad se promeni strana ili filter
  const selectedHere = leads.filter((l) => selected.has(l.id)).length;
  const allSelected =
    leads.length > 0 && selectedHere === leads.length && selected.size >= total;

  // "Izaberi sve" važi za sve strane trenutnog filtera, ne samo za prikazanu
  const toggleAll = (on: boolean) =>
    startTransition(async () => {
      let ids = leads.map((lead) => lead.id);
      if (total > leads.length) {
        const result = await getCampaignLeadIds(campaignId, {
          status: statusFilter,
          search,
        });
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        ids = result.ids;
      }
      setSelected((current) => {
        const next = new Set(current);
        for (const id of ids) {
          if (on) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    });

  const selectAll = (
    <Checkbox
      aria-label={`Izaberi sve leadove (${total})`}
      checked={allSelected || (selectedHere > 0 && "indeterminate")}
      disabled={isPending}
      onCheckedChange={(v) => toggleAll(v === true)}
    />
  );

  const toggle = (id: number, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const rowProps = useRowSelect({
    ids: leads.map((lead) => lead.id),
    isSelected: (id) => selected.has(id),
    onChange: (on, off) =>
      setSelected((current) => withSelection(current, on, off)),
  });

  const runAction = (action: LeadAction) => {
    const ids = [...selected];
    startTransition(async () => {
      const result = await updateCampaignLeads(campaignId, ids, action);
      if (result.ok) {
        toast.success(result.message);
        setSelected(new Set());
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  };

  const today = zonedIsoDay(new Date(), sendWindow.timezone);
  const nextSend = (lead: LeadItem) => (
    <NextSendButton
      lead={lead}
      today={today}
      stepCount={stepCount}
      onEdit={() =>
        setTermFor({
          ids: [lead.id],
          name: lead.name ?? lead.email,
          term: hasTerm(lead, today) ? lead : null,
          clearable: hasTerm(lead, today),
        })
      }
    />
  );

  const handleSearch = (event: FormEvent) => {
    event.preventDefault();
    router.push(href({ q: query.trim(), page: 1 }));
  };

  const stepLabel = (lead: LeadItem) => {
    if (lead.status === "completed") return `${stepCount}/${stepCount}`;
    const done = Math.max(0, lead.nextStep - 1);
    return `${done}/${stepCount}`;
  };

  return (
    <div className={cn("space-y-4", selected.size > 0 && "max-md:pb-28")}>
      <div className="flex flex-wrap items-center gap-2 max-sm:*:[button]:flex-1">
        <Button onClick={() => setDialog("contacts")}>
          <UserPlusIcon />
          Dodaj iz kontakata
        </Button>
        <Button variant="outline" onClick={() => setDialog("csv")}>
          <FileUpIcon />
          Uvezi CSV
        </Button>
        <form
          onSubmit={handleSearch}
          className="ms-auto flex w-full gap-2 sm:w-72"
        >
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pretraga po mejlu"
            aria-label="Pretraga leadova po mejlu"
          />
          <Button
            type="submit"
            variant="outline"
            size="icon"
            aria-label="Traži"
          >
            <SearchIcon />
          </Button>
        </form>
      </div>

      <nav className="flex flex-wrap gap-1.5" aria-label="Filter po statusu">
        <FilterChip
          href={href({ status: null, page: 1 })}
          active={!statusFilter}
        >
          Svi <span className="tabular-nums">{allCount}</span>
        </FilterChip>
        {LEAD_STATUSES.filter(
          (s) => (counts[s] ?? 0) > 0 || s === statusFilter,
        ).map((s) => (
          <FilterChip
            key={s}
            href={href({ status: s, page: 1 })}
            active={statusFilter === s}
          >
            {LEAD_STATUS_LABELS[s]}{" "}
            <span className="tabular-nums">{counts[s] ?? 0}</span>
          </FilterChip>
        ))}
      </nav>

      <SelectionBar
        count={selected.size}
        hidden={selected.size - selectedHere}
        onClear={() => setSelected(new Set())}
      >
        <Button
          size="sm"
          disabled={isPending}
          onClick={() =>
            setTermFor({
              ids: [...selected],
              name: null,
              term: null,
              // Za izabrane sa drugih strana se ovde ne zna imaju li termin
              clearable:
                selected.size > selectedHere ||
                leads.some(
                  (lead) => selected.has(lead.id) && hasTerm(lead, today),
                ),
            })
          }
        >
          <CalendarClockIcon data-icon="inline-start" />
          Zakaži slanje
        </Button>
        {(["pause", "resume", "restart"] as const).map((action) => (
          <Button
            key={action}
            size="sm"
            variant="outline"
            disabled={isPending}
            onClick={() => runAction(action)}
          >
            {ACTION_LABELS[action]}
          </Button>
        ))}
        <Button
          size="sm"
          variant="destructive"
          disabled={isPending}
          onClick={() => setConfirmRemove(true)}
        >
          {ACTION_LABELS.remove}
        </Button>
      </SelectionBar>

      {leads.length === 0 ? (
        <div className="rounded-md border p-8 text-center text-sm text-muted-foreground">
          {allCount === 0
            ? "Kampanja još nema leadove. Dodaj ih iz kontakata ili uvezi CSV."
            : "Nema leadova za izabrani filter."}
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-md border lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">{selectAll}</TableHead>
                  <TableHead>Lead</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Oslovljavanje</TableHead>
                  <TableHead className="text-right">Poslato</TableHead>
                  <TableHead>Sledeće slanje</TableHead>
                  <TableHead>Nalog</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.map((lead) => (
                  <TableRow
                    key={lead.id}
                    data-state={selected.has(lead.id) ? "selected" : undefined}
                    {...rowProps(lead.id)}
                  >
                    <TableCell>
                      <Checkbox
                        aria-label={`Izaberi ${lead.email}`}
                        checked={selected.has(lead.id)}
                        onCheckedChange={(v) => toggle(lead.id, v === true)}
                      />
                    </TableCell>
                    <TableCell className="max-w-72">
                      <ContactLink
                        contactId={lead.contactId}
                        className="block truncate font-medium hover:underline"
                      >
                        {lead.email}
                      </ContactLink>
                      {(lead.name || lead.company) && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {[lead.name, lead.company]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <LeadStatusBadge status={lead.status} />
                      {lead.lastError && lead.status !== "replied" && (
                        <span
                          className="mt-1 block max-w-56 truncate text-xs text-muted-foreground"
                          title={lead.lastError}
                        >
                          {lead.lastError}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <SalutationButton
                        lead={lead}
                        onEdit={() => setSalutationFor(lead)}
                      />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {stepLabel(lead)}
                      {lead.lastSentAt && (
                        <span className="block text-xs text-muted-foreground">
                          {formatDateTime(lead.lastSentAt)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {nextSend(lead)}
                    </TableCell>
                    <TableCell className="max-w-48 truncate text-sm text-muted-foreground">
                      {lead.account ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="space-y-2 lg:hidden">
            <label className="flex min-h-9 cursor-pointer items-center gap-3 px-3 text-sm text-muted-foreground">
              {selectAll}
              Izaberi sve ({total})
            </label>
            {leads.map((lead) => (
              <MobileCard key={lead.id} {...rowProps(lead.id)}>
                <div className="mb-1 flex items-start gap-3">
                  <Checkbox
                    className="mt-0.5"
                    aria-label={`Izaberi ${lead.email}`}
                    checked={selected.has(lead.id)}
                    onCheckedChange={(v) => toggle(lead.id, v === true)}
                  />
                  <div className="min-w-0 flex-1">
                    <ContactLink
                      contactId={lead.contactId}
                      className="block truncate font-medium hover:underline"
                    >
                      {lead.email}
                    </ContactLink>
                    {(lead.name || lead.company) && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {[lead.name, lead.company].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </div>
                  <LeadStatusBadge status={lead.status} />
                </div>
                <MobileField label="Oslovljavanje">
                  <SalutationButton
                    lead={lead}
                    onEdit={() => setSalutationFor(lead)}
                  />
                </MobileField>
                <MobileField label="Poslato">{stepLabel(lead)}</MobileField>
                <MobileField label="Sledeće slanje">
                  {nextSend(lead)}
                </MobileField>
                {lead.account && (
                  <MobileField label="Nalog">{lead.account}</MobileField>
                )}
                {lead.lastError && lead.status !== "replied" && (
                  <MobileField label="Greška">{lead.lastError}</MobileField>
                )}
              </MobileCard>
            ))}
          </div>
        </>
      )}

      {pageCount > 1 && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} od{" "}
            {total}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild>
              {page > 1 ? (
                <Link href={href({ page: page - 1 })}>
                  <ChevronLeftIcon />
                  Prethodna
                </Link>
              ) : (
                <span aria-disabled className="pointer-events-none opacity-50">
                  <ChevronLeftIcon />
                  Prethodna
                </span>
              )}
            </Button>
            <Button variant="outline" size="sm" asChild>
              {page < pageCount ? (
                <Link href={href({ page: page + 1 })}>
                  Sledeća
                  <ChevronRightIcon />
                </Link>
              ) : (
                <span aria-disabled className="pointer-events-none opacity-50">
                  Sledeća
                  <ChevronRightIcon />
                </span>
              )}
            </Button>
          </div>
        </div>
      )}

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Ukloniti {selected.size}{" "}
              {plural(selected.size, "lead", "leada", "leadova")}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Leadovi se uklanjaju iz kampanje i više im se ništa ne šalje.
              Kontakti u CRM-u i već poslati mejlovi ostaju.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Otkaži</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmRemove(false);
                runAction("remove");
              }}
            >
              Ukloni
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {dialog === "contacts" && (
        <AddContactsDialog
          campaignId={campaignId}
          categories={categories}
          contactStatuses={contactStatuses}
          onClose={() => setDialog(null)}
        />
      )}
      {termFor && (
        <LeadTermDialog
          campaignId={campaignId}
          sendWindow={sendWindow}
          target={termFor}
          onClose={() => setTermFor(null)}
          onSaved={() => {
            if (!termFor.name) setSelected(new Set());
          }}
        />
      )}
      {salutationFor && (
        <SalutationDialog
          lead={salutationFor}
          onClose={() => setSalutationFor(null)}
        />
      )}
      {dialog === "csv" && (
        <ImportCsvDialog
          campaignId={campaignId}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

// Kada ide sledeći mejl; klik dodeljuje ili menja termin
function NextSendButton({
  lead,
  today,
  stepCount,
  onEdit,
}: {
  lead: LeadItem;
  today: string;
  stepCount: number;
  onEdit: () => void;
}) {
  const planned =
    hasTerm(lead, today) &&
    (lead.status === "active" || lead.status === "paused");
  const text = planned ? termLabel(lead) : nextSendLabel(lead);
  if (!canSchedule(lead, stepCount)) return <>{text}</>;

  return (
    <button
      type="button"
      onClick={onEdit}
      className={cn(
        "group inline-flex items-center gap-1.5 rounded text-left tabular-nums hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        planned && "font-medium text-foreground",
      )}
      aria-label={
        planned
          ? `Termin slanja: ${text}. Izmeni`
          : `Sledeće slanje: ${text}. Zakaži termin`
      }
      title={planned ? "Izabran termin slanja" : "Izaberi termin slanja"}
    >
      {text}
      <CalendarClockIcon
        className={cn(
          "size-3.5 shrink-0",
          planned
            ? "text-primary"
            : "text-muted-foreground opacity-60 group-hover:opacity-100",
        )}
        aria-hidden
      />
    </button>
  );
}

function FilterChip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-full border px-3 py-1 text-sm transition-colors pointer-coarse:py-2",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
      <LinkPending className="inline text-current" />
    </Link>
  );
}

// --- Dodavanje iz kontakata ---

const ALL = "__all";

function AddContactsDialog({
  campaignId,
  categories,
  contactStatuses,
  onClose,
}: {
  campaignId: number;
  categories: Option[];
  contactStatuses: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [category, setCategory] = useState<string>(ALL);
  const [status, setStatus] = useState<string>("none");
  const [search, setSearch] = useState("");
  const [skipOther, setSkipOther] = useState(true);
  const [count, setCount] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const [isPending, startTransition] = useTransition();
  const requestId = useRef(0);

  const filter: ContactFilter = {
    category: category === ALL ? null : category,
    status: status === ALL ? null : status,
    search,
    skipInOtherCampaigns: skipOther,
  };
  const filterKey = JSON.stringify(filter);

  // Broj kontakata se osvežava kad se filter promeni (sa malim zadrškom)
  useEffect(() => {
    const id = ++requestId.current;
    setCounting(true);
    const timer = setTimeout(async () => {
      const result = await countContactsForCampaign(
        campaignId,
        JSON.parse(filterKey) as ContactFilter,
      );
      if (id !== requestId.current) return;
      setCounting(false);
      setCount(result.ok ? result.count : null);
      if (!result.ok) toast.error(result.error);
    }, 350);
    return () => clearTimeout(timer);
  }, [campaignId, filterKey]);

  const submit = () =>
    startTransition(async () => {
      const result = await addContactsToCampaign(campaignId, filter);
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
        onClose();
      } else {
        toast.error(result.error);
      }
    });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Dodaj leadove iz kontakata</DialogTitle>
          <DialogDescription>
            Dodaju se kontakti sa mejl adresom koji odgovaraju filteru. Oni koji
            su već u kampanji ili na listi blokiranih se preskaču.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Kategorija</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Sve kategorije</SelectItem>
                  <SelectItem value="none">Bez kategorije</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Status u projektu</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Svi statusi</SelectItem>
                  <SelectItem value="none">Nije kontaktiran</SelectItem>
                  {contactStatuses
                    .filter((s) => s !== "Nije kontaktiran")
                    .map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="lead-search">Pretraga</Label>
            <Input
              id="lead-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ime, firma ili mejl"
            />
          </div>

          <label className="flex items-start gap-3 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={skipOther}
              onCheckedChange={(v) => setSkipOther(v === true)}
            />
            <span>
              Preskoči kontakte koji su u drugoj kampanji
              <span className="block text-muted-foreground">
                Da ista osoba ne dobija dva niza mejlova u isto vreme.
              </span>
            </span>
          </label>

          <p
            className="rounded-md bg-muted px-3 py-2 text-sm"
            aria-live="polite"
          >
            {counting || count === null
              ? "Brojim kontakte…"
              : `Odgovara filteru: ${count} kontakata sa mejlom.`}
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Otkaži
          </Button>
          <Button onClick={submit} disabled={isPending || counting || !count}>
            {isPending && <Spinner data-icon="inline-start" />}
            {isPending ? "Dodavanje…" : count ? `Dodaj ${count}` : "Dodaj"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- CSV import ---

type ColumnTarget = LeadFieldKey | FullNameField | "custom" | "skip";

function ImportCsvDialog({
  campaignId,
  onClose,
}: {
  campaignId: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [targets, setTargets] = useState<ColumnTarget[]>([]);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const width = Math.max(0, ...rows.slice(0, 50).map((r) => r.length));
  const headers = hasHeader
    ? Array.from({ length: width }, (_, i) => rows[0]?.[i] || `Kolona ${i + 1}`)
    : Array.from({ length: width }, (_, i) => `Kolona ${i + 1}`);
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const emailColumns = targets.filter((t) => t === "email").length;

  const assignDefaults = (parsed: string[][], header: boolean) => {
    const cols = Math.max(0, ...parsed.slice(0, 50).map((r) => r.length));
    const heads = header ? (parsed[0] ?? []) : [];
    const mapping = header ? guessMapping(heads) : {};
    if (mapping.email === undefined) {
      const guess = guessEmailColumn(header ? parsed.slice(1) : parsed);
      if (guess !== null && !Object.values(mapping).includes(guess)) {
        mapping.email = guess;
      }
    }
    const next: ColumnTarget[] = Array.from({ length: cols }, () =>
      header ? "custom" : "skip",
    );
    for (const [key, index] of Object.entries(mapping)) {
      if (index !== undefined) next[index] = key as LeadFieldKey;
    }
    // Kolone bez naziva nemaju smisla kao placeholder
    if (header) {
      next.forEach((t, i) => {
        if (t === "custom" && !normalizeFieldKey(heads[i] ?? ""))
          next[i] = "skip";
      });
    }
    setTargets(
      header
        ? withFullNameColumn<ColumnTarget>(next, heads, parsed.slice(1), "skip")
        : next,
    );
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Fajl je veći od 10 MB.");
      return;
    }
    const parsed = parseCsv(await readCsvFile(file));
    if (parsed.length === 0) {
      toast.error("Fajl je prazan.");
      return;
    }
    setFileName(file.name);
    setRows(parsed);
    setHasHeader(true);
    assignDefaults(parsed, true);
  };

  const setTarget = (index: number, value: ColumnTarget) =>
    setTargets((current) =>
      current.map((t, i) => {
        if (i === index) return value;
        // Svako standardno polje može da bude samo jedna kolona
        if (
          value !== "custom" &&
          value !== "skip" &&
          isSameImportField(t, value)
        ) {
          return "skip";
        }
        return t;
      }),
    );

  const buildRows = (): ImportLeadRow[] =>
    dataRows.map((row) => {
      const lead: ImportLeadRow = { email: "" };
      const custom: Record<string, string> = {};
      targets.forEach((target, i) => {
        const value = (row[i] ?? "").trim();
        if (!value || target === "skip") return;
        if (target === "custom") {
          const key = normalizeFieldKey(headers[i] ?? "");
          if (key) custom[key] = value;
        } else if (isFullNameField(target)) {
          Object.assign(lead, splitFullName(value, target));
        } else {
          lead[target] = value;
        }
      });
      if (Object.keys(custom).length > 0) lead.custom = custom;
      return lead;
    });

  const runImport = async () => {
    const all = buildRows().filter((r) => r.email);
    if (all.length === 0) {
      toast.error("Nijedan red nema mejl adresu.");
      return;
    }
    if (all.length > MAX_IMPORT_ROWS) {
      toast.error(`Najviše ${MAX_IMPORT_ROWS} redova po uvozu — podeli fajl.`);
      return;
    }

    const sum = { added: 0, created: 0, skipped: 0, invalid: 0 };
    setProgress({ done: 0, total: all.length });
    for (let i = 0; i < all.length; i += IMPORT_CHUNK) {
      const part = all.slice(i, i + IMPORT_CHUNK);
      const result = await importCampaignLeads(campaignId, part);
      if (!result.ok) {
        toast.error(`${result.error} Uvezeno pre greške: ${sum.added}.`);
        setProgress(null);
        router.refresh();
        return;
      }
      sum.added += result.added;
      sum.created += result.created;
      sum.skipped += result.skipped;
      sum.invalid += result.invalid;
      setProgress({
        done: Math.min(i + IMPORT_CHUNK, all.length),
        total: all.length,
      });
    }

    const details = [
      sum.created ? `novih kontakata: ${sum.created}` : null,
      sum.skipped
        ? `preskočeno (već u kampanji ili blokirano): ${sum.skipped}`
        : null,
      sum.invalid ? `neispravnih adresa: ${sum.invalid}` : null,
    ].filter(Boolean);
    toast.success(
      `Dodato leadova: ${sum.added}.${details.length ? ` ${details.join(", ")}.` : ""}`,
    );
    router.refresh();
    onClose();
  };

  const customKeys = targets
    .map((t, i) =>
      t === "custom" ? normalizeFieldKey(headers[i] ?? "") : null,
    )
    .filter((k): k is string => !!k);

  return (
    <Dialog open onOpenChange={(open) => !open && !progress && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Uvoz leadova iz CSV-a</DialogTitle>
          <DialogDescription>
            Postojeći kontakti se prepoznaju po mejlu, a novi se prave u CRM-u.
            Dodatne kolone postaju polja za personalizaciju, npr.{" "}
            <code>{"{{grad}}"}</code>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Input
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(e) => handleFile(e.target.files?.[0])}
            disabled={!!progress}
          />

          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-muted-foreground">
                  {fileName} · {dataRows.length} redova
                </span>
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={hasHeader}
                    onCheckedChange={(v) => {
                      const header = v === true;
                      setHasHeader(header);
                      assignDefaults(rows, header);
                    }}
                  />
                  Prvi red je zaglavlje
                </label>
              </div>

              <div className="divide-y rounded-md border">
                {headers.map((header, i) => (
                  <div
                    key={i}
                    className="grid items-center gap-2 p-2 sm:grid-cols-[1fr_12rem]"
                  >
                    <div className="min-w-0 text-sm">
                      <span className="font-medium">{header}</span>
                      <CsvColumnSample
                        rows={dataRows}
                        index={i}
                        target={targets[i]}
                      />
                    </div>
                    <Select
                      value={targets[i] ?? "skip"}
                      onValueChange={(v) => setTarget(i, v as ColumnTarget)}
                    >
                      <SelectTrigger
                        className="w-full"
                        aria-label={`Polje za kolonu ${header}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[...FULL_NAME_FIELDS, ...LEAD_FIELDS].map((f) => (
                          <SelectItem key={f.key} value={f.key}>
                            {f.label}
                          </SelectItem>
                        ))}
                        {hasHeader && (
                          <SelectItem value="custom">Dodatno polje</SelectItem>
                        )}
                        <SelectItem value="skip">Preskoči</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>

              {emailColumns === 0 && (
                <p className="text-sm text-destructive">
                  Izaberi koja kolona sadrži mejl adresu.
                </p>
              )}
              {customKeys.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Dodatna polja u mejlu:{" "}
                  {customKeys.map((k) => `{{${k}}}`).join(", ")}
                </p>
              )}
            </>
          )}

          {progress && (
            <div className="space-y-1" aria-live="polite">
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{
                    width: `${(progress.done / progress.total) * 100}%`,
                  }}
                />
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {progress.done} / {progress.total}
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={!!progress}>
            Otkaži
          </Button>
          <Button
            onClick={runImport}
            disabled={!!progress || rows.length === 0 || emailColumns !== 1}
          >
            {progress && <Spinner data-icon="inline-start" />}
            {progress ? "Uvoz…" : `Uvezi ${dataRows.length || ""}`.trim()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Oslovljavanje ---

function SalutationButton({
  lead,
  onEdit,
}: {
  lead: LeadItem;
  onEdit: () => void;
}) {
  const text = fullSalutation({
    first_name: lead.firstName,
    gender: lead.gender,
    vocative: lead.vocative,
  });
  const manual = !!(lead.gender || lead.vocative);

  return (
    <button
      type="button"
      onClick={onEdit}
      className="group inline-flex max-w-56 items-center gap-1.5 rounded text-left text-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      aria-label={`Oslovljavanje: ${text}. Izmeni`}
      title={
        manual ? "Ručno podešeno" : "Automatski po imenu — klikni za ispravku"
      }
    >
      <span className="truncate">{text}</span>
      <PencilIcon
        className="size-3.5 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100"
        aria-hidden
      />
    </button>
  );
}

const AUTO = "auto";

function SalutationDialog({
  lead,
  onClose,
}: {
  lead: LeadItem;
  onClose: () => void;
}) {
  const router = useRouter();
  const [gender, setGender] = useState(
    lead.gender === "m" || lead.gender === "f" ? lead.gender : AUTO,
  );
  const [vocative, setVocative] = useState(lead.vocative ?? "");
  const [isPending, startTransition] = useTransition();

  const genderValue = gender === AUTO ? null : (gender as Gender);
  const preview = fullSalutation({
    first_name: lead.firstName,
    gender: genderValue,
    vocative,
  });

  const save = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await setContactSalutation(lead.contactId, {
        gender: gender === AUTO ? "" : gender,
        vocative,
      });
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
        onClose();
      } else {
        toast.error(result.error);
      }
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Oslovljavanje</DialogTitle>
            <DialogDescription>
              {lead.name ?? lead.email}. Važi za ovaj kontakt u svim kampanjama
              i u ručnim mejlovima.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="sal-gender">Pol</Label>
              <Select value={gender} onValueChange={setGender}>
                <SelectTrigger id="sal-gender" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>Automatski po imenu</SelectItem>
                  <SelectItem value="m">Muški</SelectItem>
                  <SelectItem value="f">Ženski</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="sal-vocative">Ime u vokativu</Label>
              <Input
                id="sal-vocative"
                value={vocative}
                onChange={(e) => setVocative(e.target.value)}
                placeholder={
                  vocativeOf(lead.firstName, genderValue) || "npr. Predraže"
                }
                maxLength={100}
                autoComplete="off"
                autoFocus
              />
            </div>
          </div>

          <p
            className="rounded-md bg-muted px-3 py-2 text-sm"
            aria-live="polite"
          >
            U mejlu: <strong>{preview},</strong>
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Otkaži
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending && <Spinner data-icon="inline-start" />}
              {isPending ? "Čuvanje…" : "Sačuvaj"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
