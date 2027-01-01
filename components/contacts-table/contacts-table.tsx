/* eslint-disable react-hooks/incompatible-library */
"use client";

import {
  flexRender,
  getCoreRowModel,
  PaginationState,
  RowSelectionState,
  SortingState,
  Updater,
  useReactTable,
  VisibilityState,
} from "@tanstack/react-table";

import {
  type ContactEditable,
  ContactFormDialog,
} from "@/components/contacts/contact-form-dialog";
import { EditStatusDialog } from "@/components/contacts/edit-status-dialog";
import { ContactToolsMenu } from "@/components/contacts/contact-tools-menu";
import { BlockedBadge } from "@/components/contacts/blocked-badge";
import { ContactCard } from "@/components/contacts/contact-card";
import { LabelPicker } from "@/components/contacts/label-picker";
import { StatusPicker } from "@/components/contacts/status-picker";
import { ImportContactsDialog } from "@/components/contacts/import-contacts-dialog";
import { ComposeEmailDialog } from "@/components/email/compose-email-dialog";
import {
  type LogContact,
  LogInteractionDialog,
} from "@/components/interactions/log-interaction-dialog";
import { CategoryBadge } from "@/components/category-badge";
import { SelectionBar } from "@/components/selection-bar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  COMMUNICATION_STATUSES,
  NO_CATEGORY_LABEL,
  type ContactCategory,
  type InterestTag,
  type Role,
} from "@/lib/constants";
import { CONTACTS_PAGE_SIZE } from "@/lib/contacts/page-size";
import { MAX_BULK, TOO_MANY } from "@/lib/contacts/bulk";
import { formatDate } from "@/lib/dates";
import { useRowSelect } from "@/lib/use-row-select";
import { cn } from "@/lib/utils";
import {
  ChevronsLeftIcon,
  ChevronsRightIcon,
  FilterIcon,
  PencilIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import type { Row } from "@tanstack/react-table";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { SearchInput } from "../ui/search-input";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "../ui/pagination";
import { AssignDialog, type AssignTarget } from "./assign-dialog";
import {
  type AssigneeOption,
  buildContactColumns,
  columnIdToLabel,
  contactName,
  type ContactRow,
  getAssigneeName,
  HIDDEN_BY_DEFAULT,
} from "./columns";
import { ContactActions, type ContactActionHandlers } from "./contact-actions";
import { ContactBulkActions } from "./contact-bulk-actions";

// Meni reda ostaje uz desnu ivicu i kad je tabela šira od ekrana. Ćelija je
// neprovidna, pa boju reda (miš, izabran) ponavlja sama.
const STICKY_ACTIONS =
  "sticky right-0 bg-background [tr:hover>&]:bg-[color-mix(in_oklab,var(--muted)_50%,var(--background))] [tr:has([aria-expanded=true])>&]:bg-[color-mix(in_oklab,var(--muted)_50%,var(--background))] [tr[data-state=selected]>&]:bg-muted";

// Vrednost "svi" u padajućim filterima (u URL-u = bez parametra)
const ALL = "__all";

type ContactsTableProps = {
  contacts: ContactRow[];
  contactsCount: number;
  viewer: Extract<Role, "admin" | "editor">;
  assignees: AssigneeOption[];
  campaigns: { id: number; name: string }[];
  categories: ContactCategory[];
  tags: InterestTag[];
};

function toEditable(contact: ContactRow): ContactEditable {
  return {
    id: contact.id,
    first_name: contact.first_name ?? null,
    last_name: contact.last_name ?? null,
    company: contact.company,
    job_title: contact.job_title,
    email: contact.email ?? null,
    phone: contact.phone ?? null,
    mobile_phone: contact.mobile_phone ?? null,
    city: contact.city ?? null,
    category: contact.category ?? null,
    notes: contact.notes ?? null,
    gender: contact.gender ?? null,
    vocative: contact.vocative ?? null,
  };
}

function ContactMobileCard({
  row,
  viewer,
  handlers,
  categories,
  tags,
  rowProps,
}: {
  row: Row<ContactRow>;
  rowProps: React.ComponentProps<"article">;
  viewer: Extract<Role, "admin" | "editor">;
  handlers: ContactActionHandlers;
  categories: ContactCategory[];
  tags: InterestTag[];
}) {
  const contact = row.original;
  const category = categories.find((c) => c.value === contact.category);
  const assignee = getAssigneeName(contact);

  return (
    <ContactCard
      contact={contact}
      rowProps={rowProps}
      name={contactName(contact)}
      selected={row.getIsSelected()}
      onSelect={(value) => row.toggleSelected(value)}
      companyLink
      badges={
        <>
          <StatusPicker
            contactId={contact.id}
            status={contact.contact_status?.[0]?.communication_status}
            pending={contact.email_pending}
          />
          <LabelPicker
            kind="tag"
            contactIds={[contact.id]}
            value={contact.contact_status?.[0]?.interest_tag}
            options={tags}
            canCreate={viewer === "admin"}
          />
          <BlockedBadge reason={contact.email_blocked} />
          {viewer === "admin" ? (
            <LabelPicker
              kind="category"
              contactIds={[contact.id]}
              value={contact.category}
              options={categories}
              canCreate
            />
          ) : (
            category && <CategoryBadge category={category} />
          )}
        </>
      }
      meta={[
        assignee ? `Dodeljeno: ${assignee}` : "Nije dodeljeno",
        contact.created_at && `dodat ${formatDate(contact.created_at)}`,
      ]
        .filter(Boolean)
        .join(" · ")}
      menu={
        <ContactActions contact={contact} viewer={viewer} handlers={handlers} />
      }
      onCompose={() => handlers.onCompose(contact)}
      onLog={() => handlers.onLog(contact)}
    />
  );
}

export function ContactsTable({
  contacts: data,
  contactsCount,
  viewer,
  assignees,
  campaigns,
  categories,
  tags,
}: ContactsTableProps) {
  const router = useRouter();
  const isAdmin = viewer === "admin";
  const pagesCount = useMemo(
    () => Math.max(1, Math.ceil(contactsCount / CONTACTS_PAGE_SIZE)),
    [contactsCount],
  );

  // Podrazumevano abecedno po firmi — mora da prati redosled sa servera
  // (app/contacts/page.tsx), inače bi strelica pokazivala pogrešnu kolonu
  const defaultSort = useMemo(() => ({ id: "company", desc: false }), []);

  const searchParams = useSearchParams();
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1") || 1);
  const searchQuery = searchParams.get("q") ?? "";
  const urlSortingState = useMemo(() => {
    const sort = searchParams.get("sort");
    return sort
      ? [{ id: sort.split(":")[0], desc: sort.split(":")[1] === "desc" }]
      : [defaultSort];
  }, [searchParams, defaultSort]);

  const [paginationState, setPaginationState] = useState<PaginationState>({
    pageIndex: page - 1,
    pageSize: CONTACTS_PAGE_SIZE,
  });
  const [sortingState, setSortingState] =
    useState<SortingState>(urlSortingState);
  const [columnVisibility, setColumnVisibility] =
    useState<VisibilityState>(HIDDEN_BY_DEFAULT);
  // Izabrani kontakti po ID-u, zajedno sa podacima: ostaju izabrani i kad se
  // promeni strana, redosled, pretraga ili filter, iako tada nisu u tabeli
  const [selected, setSelected] = useState<Record<string, ContactRow>>({});
  const [searchValue, setSearchValue] = useState(searchQuery);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [isSearching, startSearch] = useTransition();

  const [assignTarget, setAssignTarget] = useState<AssignTarget | null>(null);
  const [formTarget, setFormTarget] = useState<
    { mode: "create" } | { mode: "edit"; contact: ContactRow } | null
  >(null);
  // Dijalozi za status i kontaktiranje rade i za jedan i za više kontakata,
  // pa im je meta uvek lista
  const [statusTarget, setStatusTarget] = useState<ContactRow[] | null>(null);
  const [logTarget, setLogTarget] = useState<LogContact[] | null>(null);
  const [composeTarget, setComposeTarget] = useState<LogContact | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    setPaginationState((prev) => ({
      ...prev,
      pageIndex: page - 1,
    }));
  }, [page]);

  useEffect(() => {
    setSortingState(urlSortingState);
  }, [urlSortingState]);

  // Sinhronizuj input iz URL-a (back/forward navigacija), ali nikad dok
  // korisnik kuca — inače odgovor servera pregazi sveže otkucana slova
  useEffect(() => {
    if (document.activeElement === searchInputRef.current) return;
    setSearchValue(searchQuery);
  }, [searchQuery]);

  const handlers: ContactActionHandlers = useMemo(
    () => ({
      onAssign: (contact) => setAssignTarget({ kind: "single", contact }),
      onCompose: (contact) =>
        setComposeTarget({ id: contact.id, name: contactName(contact) }),
      onEdit: (contact) => setFormTarget({ mode: "edit", contact }),
      onEditStatus: (contact) => setStatusTarget([contact]),
      onLog: (contact) =>
        setLogTarget([{ id: contact.id, name: contactName(contact) }]),
      // Obrisan kontakt ne sme da ostane u izboru za grupne akcije
      onDeleted: (contact) =>
        setSelected((current) => {
          const next = { ...current };
          delete next[contact.id];
          return next;
        }),
    }),
    [],
  );

  const columns = useMemo(
    () => buildContactColumns({ viewer, handlers, categories, tags }),
    [viewer, handlers, categories, tags],
  );

  // Prazna vrednost = svi kontakti; "bez" = kontakti bez kategorije
  const categoryFilters = [
    { value: "", label: "Svi" },
    ...categories.map((c) => ({ value: c.value, label: c.label })),
    { value: "bez", label: NO_CATEGORY_LABEL },
  ];

  const handlePaginationChange = (updater: Updater<PaginationState>) => {
    const newState =
      typeof updater === "function" ? updater(paginationState) : updater;

    setPaginationState(newState);

    const params = new URLSearchParams(searchParams);

    if (newState.pageIndex === 0) {
      params.delete("page");
    } else {
      params.set("page", (newState.pageIndex + 1).toString());
    }

    router.push(`?${params.toString()}`);
  };

  const handleSortingChange = (updater: Updater<SortingState>) => {
    const newState = typeof updater === "function" ? updater([]) : updater;
    const params = new URLSearchParams(searchParams);

    if (
      newState.length === 0 ||
      (newState[0].id === defaultSort.id &&
        newState[0].desc === defaultSort.desc)
    ) {
      params.delete("sort");
    } else {
      params.set(
        "sort",
        `${newState[0].id}:${newState[0].desc ? "desc" : "asc"}`,
      );
    }

    params.delete("page"); // reset page to 1 when sorting changes
    router.push(`?${params.toString()}`);
  };

  // Pretraga radi dok se kuca — debounce pa upis u URL (q parametar)
  useEffect(() => {
    const handle = setTimeout(() => {
      const current = searchParams.get("q") ?? "";
      const next = searchValue.trim();
      if (next === current) return;

      const params = new URLSearchParams(searchParams);

      if (next) {
        params.set("q", next);
      } else {
        params.delete("q");
      }

      params.delete("page");
      // replace + bez skrolovanja: kucanje ne pravi istoriju niti pomera stranu
      startSearch(() => {
        router.replace(`?${params.toString()}`, { scroll: false });
      });
    }, 300);

    return () => clearTimeout(handle);
  }, [searchValue, searchParams, router]);

  const rowSelection = useMemo<RowSelectionState>(
    () => Object.fromEntries(Object.keys(selected).map((id) => [id, true])),
    [selected],
  );

  const handleSelectionChange = (updater: Updater<RowSelectionState>) => {
    const next =
      typeof updater === "function" ? updater(rowSelection) : updater;
    const result: Record<string, ContactRow> = {};
    for (const id of Object.keys(next)) {
      if (!next[id]) continue;
      const contact = selected[id] ?? data.find((row) => String(row.id) === id);
      if (contact) result[id] = contact;
    }
    if (Object.keys(result).length > MAX_BULK) {
      toast.error(TOO_MANY);
      return;
    }
    setSelected(result);
  };

  // Za kontakte koji su na ovoj strani uzimaju se sveži podaci, ne oni iz
  // trenutka kad su izabrani
  const selectedContacts = useMemo(() => {
    const fresh = new Map(data.map((row) => [row.id, row]));
    return Object.values(selected).map((row) => fresh.get(row.id) ?? row);
  }, [selected, data]);
  const clearSelection = () => setSelected({});

  const table = useReactTable({
    data,
    columns,
    // Bez ovoga je izbor vezan za redni broj reda, pa se na drugoj strani
    // izaberu pogrešni kontakti
    getRowId: (row) => String(row.id),
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,

    pageCount: pagesCount,
    autoResetPageIndex: false,
    onPaginationChange: handlePaginationChange,

    onSortingChange: handleSortingChange,
    manualSorting: true,
    enableSorting: true,

    onColumnVisibilityChange: setColumnVisibility,

    onRowSelectionChange: handleSelectionChange,

    state: {
      pagination: paginationState,
      sorting: sortingState,
      columnVisibility,
      rowSelection,
    },
  });

  const rowProps = useRowSelect({
    ids: data.map((row) => String(row.id)),
    isSelected: (id) => !!rowSelection[id],
    onChange: (on, off) =>
      handleSelectionChange((current) => ({
        ...current,
        ...Object.fromEntries(off.map((id) => [id, false])),
        ...Object.fromEntries(on.map((id) => [id, true])),
      })),
  });

  // Filteri žive u URL-u; prazno = bez filtera
  const activeCategory = searchParams.get("category") ?? "";
  const activeStatus = searchParams.get("status") ?? "";
  const activeAssignee = searchParams.get("assignee") ?? "";

  const setFilter = (
    key: "category" | "status" | "assignee",
    value: string,
  ) => {
    const params = new URLSearchParams(searchParams);

    if (value && value !== ALL) params.set(key, value);
    else params.delete(key);

    params.delete("page");
    router.push(`?${params.toString()}`);
  };

  const clearFilters = () => {
    const params = new URLSearchParams(searchParams);
    for (const key of ["category", "status", "assignee"]) params.delete(key);
    params.delete("page");
    router.push(`?${params.toString()}`);
  };

  const assigneeLabel = (value: string) => {
    if (value === "none") return "Nedodeljeni";
    if (value === "any") return "Dodeljeni bilo kome";
    const user = assignees.find((a) => String(a.id) === value);
    return user?.full_name ?? user?.email ?? `Korisnik #${value}`;
  };

  // Aktivni filteri se vide kao oznake ispod pretrage, svaka sa ×
  const activeFilters = [
    activeCategory && {
      key: "category" as const,
      label: `Kategorija: ${
        categoryFilters.find((f) => f.value === activeCategory)?.label ??
        activeCategory
      }`,
    },
    activeStatus && {
      key: "status" as const,
      label: `Status: ${activeStatus}`,
    },
    activeAssignee && {
      key: "assignee" as const,
      label: `Dodeljeno: ${assigneeLabel(activeAssignee)}`,
    },
  ].filter((f) => !!f);

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          inputRef={searchInputRef}
          value={searchValue}
          onChange={setSearchValue}
          label="Pretraga kontakata"
          placeholder="Ime i prezime, firma, mejl, telefon…"
          pending={isSearching || searchValue.trim() !== searchQuery}
          className="max-w-sm"
        />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant={activeFilters.length ? "secondary" : "outline"}
              size={activeFilters.length ? "default" : "icon"}
              aria-label="Filteri"
              title="Filteri"
            >
              <FilterIcon />
              {activeFilters.length > 0 && (
                <span className="tabular-nums">{activeFilters.length}</span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Kategorija</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={activeCategory || ALL}
                  onValueChange={(v) => setFilter("category", v)}
                >
                  {categoryFilters.map((filter) => (
                    <DropdownMenuRadioItem
                      key={filter.value || ALL}
                      value={filter.value || ALL}
                    >
                      {filter.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Status</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={activeStatus || ALL}
                  onValueChange={(v) => setFilter("status", v)}
                >
                  <DropdownMenuRadioItem value={ALL}>
                    Svi statusi
                  </DropdownMenuRadioItem>
                  {COMMUNICATION_STATUSES.map((status) => (
                    <DropdownMenuRadioItem key={status} value={status}>
                      {status}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Dodeljeno</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                <DropdownMenuRadioGroup
                  value={activeAssignee || ALL}
                  onValueChange={(v) => setFilter("assignee", v)}
                >
                  <DropdownMenuRadioItem value={ALL}>Svi</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="none">
                    Nedodeljeni
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="any">
                    Dodeljeni bilo kome
                  </DropdownMenuRadioItem>
                  {assignees.length > 0 && <DropdownMenuSeparator />}
                  {assignees.map((user) => (
                    <DropdownMenuRadioItem
                      key={user.id}
                      value={String(user.id)}
                    >
                      {user.full_name ?? user.email ?? `Korisnik #${user.id}`}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            {activeFilters.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={clearFilters}>
                  <XIcon />
                  Poništi filtere
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {isAdmin && (
          <Button
            size="icon"
            variant="ghost"
            asChild
            aria-label="Uredi kategorije"
            title="Uredi kategorije"
          >
            <Link href="/admin/kategorije">
              <PencilIcon />
            </Link>
          </Button>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="ml-auto hidden md:inline-flex">
              Kolone
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {table
              .getAllColumns()
              .filter((column) => column.getCanHide())
              .map((column) => {
                return (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    checked={column.getIsVisible()}
                    onCheckedChange={(value) =>
                      column.toggleVisibility(!!value)
                    }
                  >
                    {columnIdToLabel(column.id)}
                  </DropdownMenuCheckboxItem>
                );
              })}
          </DropdownMenuContent>
        </DropdownMenu>

        {isAdmin && <ContactToolsMenu onImport={() => setImportOpen(true)} />}

        {isAdmin && (
          <Button
            onClick={() => setFormTarget({ mode: "create" })}
            className="ml-auto md:ml-0"
          >
            <PlusIcon data-icon="inline-start" />
            Novi kontakt
          </Button>
        )}
      </div>

      {activeFilters.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {activeFilters.map((filter) => (
            <Button
              key={filter.key}
              size="xs"
              variant="secondary"
              onClick={() => setFilter(filter.key, "")}
              aria-label={`Ukloni filter ${filter.label}`}
            >
              {filter.label}
              <XIcon data-icon="inline-end" />
            </Button>
          ))}
        </div>
      )}

      <div className="mt-2 flex min-h-8 items-end">
        <p className="text-sm text-muted-foreground">
          {contactsCount === 0
            ? "Nema kontakata"
            : `${(page - 1) * CONTACTS_PAGE_SIZE + 1}–${(page - 1) * CONTACTS_PAGE_SIZE + data.length} od ${contactsCount}`}
        </p>
      </div>

      <SelectionBar
        count={selectedContacts.length}
        hidden={
          selectedContacts.length -
          table.getRowModel().rows.filter((row) => row.getIsSelected()).length
        }
        onClear={clearSelection}
      >
        <ContactBulkActions
          contacts={selectedContacts}
          viewer={viewer}
          campaigns={campaigns}
          categories={categories}
          tags={tags}
          onAssign={(contacts) => setAssignTarget({ kind: "bulk", contacts })}
          onEditStatus={setStatusTarget}
          onLog={(contacts) =>
            setLogTarget(
              contacts.map((c) => ({ id: c.id, name: contactName(c) })),
            )
          }
          onDone={clearSelection}
        />
      </SelectionBar>

      <div className="space-y-3 md:hidden">
        {table.getRowModel().rows?.length ? (
          table
            .getRowModel()
            .rows.map((row) => (
              <ContactMobileCard
                key={row.id}
                row={row}
                rowProps={rowProps(row.id)}
                viewer={viewer}
                handlers={handlers}
                categories={categories}
                tags={tags}
              />
            ))
        ) : (
          <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
            Nema kontakata za ovu pretragu.
          </div>
        )}
      </div>

      <div className="hidden overflow-hidden rounded-md border md:block">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  return (
                    <TableHead
                      key={header.id}
                      className={cn(
                        "px-3",
                        header.column.id === "actions" && STICKY_ACTIONS,
                      )}
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                  {...rowProps(row.id)}
                >
                  {/* Bez `capitalize`: vrednosti se prikazuju tačno onako kako
                    su unete u bazu */}
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={cn(
                        "px-3",
                        cell.column.id === "actions" && STICKY_ACTIONS,
                      )}
                    >
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center"
                >
                  Nema kontakata za ovu pretragu.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Pagination className="mt-4">
        <PaginationContent>
          {table.getState().pagination.pageIndex >= 1 && (
            <PaginationItem>
              <PaginationLink onClick={() => table.setPageIndex(0)}>
                <span className="sr-only">Prva strana</span>
                <ChevronsLeftIcon data-icon="inline-start" />
              </PaginationLink>
            </PaginationItem>
          )}

          <PaginationItem>
            <PaginationPrevious
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
            />
          </PaginationItem>

          {table.getState().pagination.pageIndex - 5 >= 0 && (
            <PaginationItem>
              <PaginationLink onClick={() => table.setPageIndex((x) => x - 5)}>
                {table.getState().pagination.pageIndex - 4}
              </PaginationLink>
            </PaginationItem>
          )}

          <PaginationItem>
            <PaginationLink isActive>
              {table.getState().pagination.pageIndex + 1}
            </PaginationLink>
          </PaginationItem>

          {table.getState().pagination.pageIndex + 5 < pagesCount && (
            <PaginationItem>
              <PaginationLink onClick={() => table.setPageIndex((x) => x + 5)}>
                {table.getState().pagination.pageIndex + 6}
              </PaginationLink>
            </PaginationItem>
          )}

          <PaginationItem>
            <PaginationNext
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
            />
          </PaginationItem>

          {table.getState().pagination.pageIndex + 1 < pagesCount && (
            <PaginationItem>
              <PaginationLink
                onClick={() => table.setPageIndex(pagesCount - 1)}
              >
                <span className="sr-only">Poslednja strana</span>
                <ChevronsRightIcon data-icon="inline-end" />
              </PaginationLink>
            </PaginationItem>
          )}
        </PaginationContent>
      </Pagination>

      <AssignDialog
        target={assignTarget}
        assignees={assignees}
        onClose={() => setAssignTarget(null)}
        onSuccess={() => {
          if (assignTarget?.kind === "bulk") clearSelection();
          setAssignTarget(null);
        }}
      />

      {formTarget && (
        <ContactFormDialog
          key={formTarget.mode === "edit" ? formTarget.contact.id : "create"}
          contact={
            formTarget.mode === "edit" ? toEditable(formTarget.contact) : null
          }
          categories={categories}
          onClose={() => setFormTarget(null)}
        />
      )}

      {importOpen && (
        <ImportContactsDialog
          categories={categories}
          onClose={() => setImportOpen(false)}
        />
      )}

      {logTarget && (
        <LogInteractionDialog
          key={logTarget.map((c) => c.id).join(",")}
          contacts={logTarget}
          tags={tags}
          canCreateTag={isAdmin}
          onClose={() => setLogTarget(null)}
          onSaved={() => {
            if (logTarget.length > 1) clearSelection();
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

      {statusTarget && (
        <EditStatusDialog
          key={statusTarget.map((c) => c.id).join(",")}
          contacts={statusTarget.map((contact) => ({
            id: contact.id,
            name: contactName(contact),
          }))}
          // Postojeći status/oznaka se predlažu samo kad je izabran jedan
          // kontakt — kod više njih nema jedne zajedničke vrednosti
          currentStatus={
            statusTarget.length === 1
              ? (statusTarget[0].contact_status?.[0]?.communication_status ??
                null)
              : undefined
          }
          currentTag={
            statusTarget.length === 1
              ? (statusTarget[0].contact_status?.[0]?.interest_tag ?? null)
              : undefined
          }
          tags={tags}
          canCreateTag={isAdmin}
          onClose={() => setStatusTarget(null)}
          onSaved={() => {
            if (statusTarget.length > 1) clearSelection();
          }}
        />
      )}
    </div>
  );
}
