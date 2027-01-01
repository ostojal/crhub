"use client";

import { useRowSelect, withSelection } from "@/lib/use-row-select";
import { ContactLink } from "@/components/contact-link";
import { CategoryBadge } from "@/components/category-badge";
import { BlockedBadge } from "@/components/contacts/blocked-badge";
import { ContactCard } from "@/components/contacts/contact-card";
import { CopyButton } from "@/components/copy-button";
import { dashValue } from "@/components/data-table";
import { ComposeEmailDialog } from "@/components/email/compose-email-dialog";
import {
  type LogContact,
  LogInteractionDialog,
} from "@/components/interactions/log-interaction-dialog";
import { SelectionBar } from "@/components/selection-bar";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchInput } from "@/components/ui/search-input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { InterestTag } from "@/lib/constants";
import { MAX_BULK, TOO_MANY } from "@/lib/contacts/bulk";
import type { BlocklistRow } from "@/lib/database.types";
import { formatDate } from "@/lib/dates";
import { formatPhoneNumber } from "@/lib/format";
import { matchesSearch } from "@/lib/search-text";
import {
  ChevronDown,
  ChevronDownIcon,
  ChevronsUpDown,
  ChevronUp,
  MailIcon,
  PhoneOutgoingIcon,
} from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";

export type MyContact = {
  id: number;
  assigned_at: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  mobile_phone: string | null;
  city: string | null;
  notes: string | null;
  status: string | null;
  interest_tag: string | null;
  // Mejl čeka slanje — status se prikazuje kao "Zakazano"
  email_pending: boolean;
  // Zašto na adresu ne treba slati (blok lista); null = sve je u redu
  email_blocked: BlocklistRow["reason"] | null;
};

// Redova odjednom na ekranu; ostali se otvaraju dugmetom
const PORTION = 50;

function displayName(contact: MyContact): string {
  return (
    [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "—"
  );
}

// "Već kontaktiran" = status je pomeren sa početnog. "Neuspelo" ostaje gore:
// mejl nije stigao, pa kontakt treba kontaktirati na drugi način.
function isContacted({ status }: MyContact): boolean {
  return !!status && status !== "Nije kontaktiran" && status !== "Neuspelo";
}

const COLLATOR = new Intl.Collator("sr-Latn");

const SORTS = {
  name: displayName,
  company: (c: MyContact) => c.company ?? "",
  status: (c: MyContact) => c.status ?? "",
  assigned_at: (c: MyContact) => c.assigned_at,
};
type Sort = { key: keyof typeof SORTS; desc: boolean };

export function MyContactsView({
  contacts,
  tags,
}: {
  contacts: MyContact[];
  tags: InterestTag[];
}) {
  const [logTargets, setLogTargets] = useState<LogContact[] | null>(null);
  const [composeTarget, setComposeTarget] = useState<LogContact | null>(null);
  const [showContacted, setShowContacted] = useState(false);
  const [search, setSearch] = useState("");
  // Lista se filtrira u pozadini — kucanje ostaje glatko i sa puno kontakata
  const deferredSearch = useDeferredValue(search);
  const [sort, setSort] = useState<Sort>({ key: "assigned_at", desc: true });
  // Izbor je po ID-u kontakta, pa pretraga i sortiranje ne menjaju ko je
  // izabran
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());

  const [pending, contacted] = useMemo(() => {
    const done: MyContact[] = [];
    const todo: MyContact[] = [];
    const value = SORTS[sort.key];
    const sorted = [...contacts].sort(
      (a, b) =>
        COLLATOR.compare(value(a), value(b)) * (sort.desc ? -1 : 1) ||
        a.id - b.id,
    );

    for (const contact of sorted) {
      const matches = matchesSearch(
        [
          contact.first_name,
          contact.last_name,
          contact.company,
          contact.job_title,
          contact.city,
          contact.email,
          contact.phone,
          contact.mobile_phone,
        ],
        deferredSearch,
      );
      if (matches) (isContacted(contact) ? done : todo).push(contact);
    }

    return [todo, done];
  }, [contacts, deferredSearch, sort]);

  const searching = deferredSearch.trim() !== "";
  const contactedOpen = showContacted || searching;

  const chosen = contacts.filter((contact) => selected.has(contact.id));
  const shown = new Set(
    [...pending, ...(contactedOpen ? contacted : [])].map((c) => c.id),
  );

  const select = (on: number[], off: number[]) =>
    setSelected((current) => withSelection(current, on, off));

  const target = (contact: MyContact): LogContact => ({
    id: contact.id,
    name: displayName(contact),
  });

  const list = {
    selected,
    sort,
    onSort: (key: Sort["key"]) =>
      setSort((current) => ({
        key,
        desc: current.key === key ? !current.desc : key === "assigned_at",
      })),
    onSelect: select,
    onCompose: (contact: MyContact) => setComposeTarget(target(contact)),
    onLog: (contact: MyContact) => setLogTargets([target(contact)]),
  };

  return (
    // Prostor da traka sa akcijama na telefonu ne prekrije poslednju karticu
    <div className={chosen.length > 0 ? "max-md:pb-28" : undefined}>
      {contacts.length > 0 && (
        <SearchInput
          value={search}
          onChange={setSearch}
          label="Pretraga mojih kontakata"
          placeholder="Ime, firma, mejl, telefon…"
          pending={search !== deferredSearch}
          className="mb-4 sm:max-w-sm"
        />
      )}

      <SelectionBar
        count={chosen.length}
        hidden={chosen.filter((c) => !shown.has(c.id)).length}
        onClear={() => setSelected(new Set())}
      >
        <Button
          size="sm"
          disabled={chosen.length > MAX_BULK}
          title={chosen.length > MAX_BULK ? TOO_MANY : undefined}
          onClick={() => setLogTargets(chosen.map(target))}
        >
          <PhoneOutgoingIcon data-icon="inline-start" />
          Evidentiraj izabrane
        </Button>
      </SelectionBar>

      {pending.length > 0 ? (
        <ContactList
          key={`p-${deferredSearch}`}
          contacts={pending}
          tags={tags}
          {...list}
        />
      ) : (
        <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
          {contacts.length === 0
            ? "Nemaš dodeljenih kontakata."
            : searching
              ? "Nijedan nekontaktiran kontakt ne odgovara pretrazi."
              : "Svi dodeljeni kontakti su već kontaktirani."}
        </div>
      )}

      {contacted.length > 0 && (
        <section className="mt-8">
          <Button
            variant="outline"
            className="w-full justify-between"
            onClick={() => setShowContacted((open) => !open)}
            aria-expanded={contactedOpen}
          >
            <span>Već kontaktirani ({contacted.length})</span>
            <ChevronDownIcon
              className={`size-4 transition-transform ${contactedOpen ? "rotate-180" : ""}`}
            />
          </Button>

          {contactedOpen && (
            <div className="mt-3">
              <ContactList
                key={`c-${deferredSearch}`}
                contacts={contacted}
                tags={tags}
                {...list}
              />
            </div>
          )}
        </section>
      )}

      {logTargets && (
        <LogInteractionDialog
          key={logTargets.map((c) => c.id).join(",")}
          contacts={logTargets}
          tags={tags}
          // Oznake dodaje admin; korisnik bira postojeće
          canCreateTag={false}
          onClose={() => setLogTargets(null)}
          onSaved={() => {
            if (logTargets.length > 1) setSelected(new Set());
          }}
        />
      )}

      {composeTarget && (
        <ComposeEmailDialog
          key={composeTarget.id}
          contactId={composeTarget.id}
          contactName={composeTarget.name}
          onClose={() => setComposeTarget(null)}
        />
      )}
    </div>
  );
}

function ContactList({
  contacts,
  tags,
  selected,
  sort,
  onSort,
  onSelect,
  onCompose,
  onLog,
}: {
  contacts: MyContact[];
  tags: InterestTag[];
  selected: ReadonlySet<number>;
  sort: Sort;
  onSort: (key: Sort["key"]) => void;
  onSelect: (on: number[], off: number[]) => void;
  onCompose: (contact: MyContact) => void;
  onLog: (contact: MyContact) => void;
}) {
  const [limit, setLimit] = useState(PORTION);
  const visible = contacts.slice(0, limit);
  const picked = visible.filter((c) => selected.has(c.id)).length;
  const allPicked = picked === visible.length;

  const toggle = (ids: number[], on: boolean) =>
    onSelect(on ? ids : [], on ? [] : ids);
  const rowProps = useRowSelect({
    ids: visible.map((c) => c.id),
    isSelected: (id) => selected.has(id),
    onChange: onSelect,
  });

  const selectAll = (
    <Checkbox
      checked={allPicked || (picked > 0 && "indeterminate")}
      onCheckedChange={(value) =>
        toggle(
          visible.map((c) => c.id),
          value === true,
        )
      }
      aria-label="Izaberi sve prikazane"
    />
  );

  const badges = (contact: MyContact) => {
    const tag = tags.find((t) => t.value === contact.interest_tag);
    return (
      <>
        <StatusBadge status={contact.status} pending={contact.email_pending} />
        {tag && <CategoryBadge category={tag} />}
        <BlockedBadge reason={contact.email_blocked} />
      </>
    );
  };

  const head = (key: Sort["key"], label: string) => {
    const active = sort.key === key;
    const Icon = !active ? ChevronsUpDown : sort.desc ? ChevronDown : ChevronUp;
    return (
      <TableHead
        aria-sort={
          active ? (sort.desc ? "descending" : "ascending") : undefined
        }
      >
        <button
          type="button"
          onClick={() => onSort(key)}
          className="inline-flex cursor-pointer items-center gap-1 rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {label}
          <Icon className="size-3.5 opacity-60" aria-hidden />
        </button>
      </TableHead>
    );
  };

  return (
    <>
      <div className="space-y-3 lg:hidden">
        <label className="flex min-h-9 cursor-pointer items-center gap-3 px-3 text-sm text-muted-foreground">
          {selectAll}
          Izaberi sve prikazane ({visible.length})
        </label>
        {visible.map((contact) => (
          <ContactCard
            key={contact.id}
            contact={contact}
            name={displayName(contact)}
            selected={selected.has(contact.id)}
            onSelect={(on) => toggle([contact.id], on)}
            rowProps={rowProps(contact.id)}
            badges={badges(contact)}
            meta={`Dodeljen ${formatDate(contact.assigned_at)}`}
            onCompose={() => onCompose(contact)}
            onLog={() => onLog(contact)}
          />
        ))}
      </div>

      <div className="hidden overflow-hidden rounded-md border lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">{selectAll}</TableHead>
              {head("name", "Ime i prezime")}
              {head("company", "Kompanija")}
              {head("status", "Status")}
              <TableHead>Telefon</TableHead>
              <TableHead>Email</TableHead>
              {head("assigned_at", "Dodeljeno")}
              <TableHead>
                <span className="sr-only">Akcije</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((contact) => {
              const phone = contact.phone || contact.mobile_phone;
              const name = displayName(contact);
              return (
                <TableRow
                  key={contact.id}
                  data-state={selected.has(contact.id) ? "selected" : undefined}
                  {...rowProps(contact.id)}
                >
                  <TableCell>
                    <Checkbox
                      checked={selected.has(contact.id)}
                      onCheckedChange={(value) =>
                        toggle([contact.id], value === true)
                      }
                      aria-label={`Izaberi kontakt ${name}`}
                    />
                  </TableCell>
                  <TableCell className="max-w-56 whitespace-normal">
                    <ContactLink
                      contactId={contact.id}
                      className="font-medium break-words underline-offset-4 hover:underline"
                    >
                      {name}
                    </ContactLink>
                    {contact.notes && (
                      <p
                        className="line-clamp-1 text-xs text-muted-foreground"
                        title={contact.notes}
                      >
                        {contact.notes}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="max-w-56 whitespace-normal">
                    <p className="break-words">{dashValue(contact.company)}</p>
                    {contact.job_title && (
                      <p className="text-xs break-words text-muted-foreground">
                        {contact.job_title}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      {badges(contact)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      {dashValue(formatPhoneNumber(phone))}
                      {phone && <CopyButton value={phone} label="Telefon" />}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex max-w-56 items-center gap-1">
                      <span
                        className="truncate"
                        title={contact.email ?? undefined}
                      >
                        {dashValue(contact.email)}
                      </span>
                      {contact.email && (
                        <CopyButton value={contact.email} label="Email" />
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {formatDate(contact.assigned_at)}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        onClick={() => onCompose(contact)}
                        disabled={!contact.email}
                        title={
                          contact.email
                            ? undefined
                            : "Kontakt nema email adresu"
                        }
                      >
                        <MailIcon data-icon="inline-start" />
                        Mejl
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onLog(contact)}
                      >
                        <PhoneOutgoingIcon data-icon="inline-start" />
                        Evidentiraj
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {contacts.length > limit && (
        <div className="mt-3 text-center">
          <Button
            variant="outline"
            onClick={() => setLimit((value) => value + PORTION)}
          >
            Prikaži još ({contacts.length - limit})
          </Button>
        </div>
      )}
    </>
  );
}
