/* eslint-disable react-hooks/incompatible-library */
"use client";

import {
  flexRender,
  getCoreRowModel,
  PaginationState,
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
import { StatusPicker } from "@/components/contacts/status-picker";
import { ImportContactsDialog } from "@/components/contacts/import-contacts-dialog";
import { ComposeEmailDialog } from "@/components/email/compose-email-dialog";
import {
  type LogContact,
  LogInteractionDialog,
} from "@/components/interactions/log-interaction-dialog";
import { CategoryBadge } from "@/components/category-badge";
import { CopyButton } from "@/components/copy-button";
import { Checkbox } from "@/components/ui/checkbox";
import { MobileCard, MobileField } from "@/components/ui/mobile-list";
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
  type Role,
} from "@/lib/constants";
import { formatPhoneNumber } from "@/lib/format";
import { format } from "date-fns";
import {
  ChevronsLeftIcon,
  ChevronsRightIcon,
  FilterIcon,
  NotebookTextIcon,
  PencilIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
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
} from "./columns";
import { ContactActions, type ContactActionHandlers } from "./contact-actions";
import { ContactBulkActions } from "./contact-bulk-actions";

// Vrednost "svi" u padajućim filterima (u URL-u = bez parametra)
const ALL = "__all";

type ContactsTableProps = {
  contacts: ContactRow[];
  contactsCount: number;
  viewer: Extract<Role, "admin" | "editor">;
  assignees: AssigneeOption[];
  campaigns: { id: number; name: string }[];
  categories: ContactCategory[];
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

// Mobilni prikaz jednog kontakta — sve u jednom pogledu, bez horizontalnog
// skrolovanja tabele.
function ContactMobileCard({
  row,
  viewer,
  handlers,
  categories,
}: {
  row: Row<ContactRow>;
  viewer: Extract<Role, "admin" | "editor">;
  handlers: ContactActionHandlers;
  categories: ContactCategory[];
}) {
  const contact = row.original;
  const assignee = getAssigneeName(contact);
  const status = contact.contact_status?.[0]?.communication_status;
  const category = categories.find((c) => c.value === contact.category);

  return (
    <MobileCard className="space-y-2">
      <div className="flex items-start gap-2">
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label="Izaberi kontakt"
          className="mt-1"
        />
        <div className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <Link
              href={`/contacts/${contact.id}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {contactName(contact)}
            </Link>
            {contact.notes && (
              <NotebookTextIcon className="size-4 shrink-0 text-muted-foreground" />
            )}
          </span>
        </div>
        <ContactActions contact={contact} viewer={viewer} handlers={handlers} />
      </div>

      <div className="border-t pt-2">
        {contact.company && (
          <MobileField label="Kompanija">
            <Link
              href={`/firme/${encodeURIComponent(contact.company)}`}
              className="underline-offset-4 hover:underline"
            >
              {contact.company}
            </Link>
          </MobileField>
        )}
        {contact.job_title && (
          <MobileField label="Pozicija">{contact.job_title}</MobileField>
        )}
        {category && (
          <MobileField label="Kategorija">
            <CategoryBadge category={category} />
          </MobileField>
        )}
        {contact.email && (
          <MobileField label="Email">
            <span className="inline-flex items-center gap-1">
              {contact.email}
              <CopyButton value={contact.email} label="Email" />
            </span>
          </MobileField>
        )}
        {contact.phone && (
          <MobileField label="Telefon">
            <span className="inline-flex items-center gap-1">
              {formatPhoneNumber(contact.phone)}
              <CopyButton value={contact.phone} label="Telefon" />
            </span>
          </MobileField>
        )}
        <MobileField label="Status">
          <StatusPicker
            contactId={contact.id}
            status={status}
            pending={contact.email_pending}
          />
        </MobileField>
        {contact.created_at && (
          <MobileField label="Dodat">
            {format(contact.created_at, "dd.MM.yyyy.")}
          </MobileField>
        )}
        <MobileField label="Dodeljeno">{assignee ?? "—"}</MobileField>
        {contact.notes && (
          <MobileField label="Beleška">
            <span className="whitespace-pre-wrap normal-case">
              {contact.notes}
            </span>
          </MobileField>
        )}
      </div>
    </MobileCard>
  );
}

export function ContactsTable({
  contacts: data,
  contactsCount,
  viewer,
  assignees,
  campaigns,
  categories,
}: ContactsTableProps) {
  const router = useRouter();
  const isAdmin = viewer === "admin";
  const pagesCount = useMemo(
    () => Math.ceil(contactsCount / 25),
    [contactsCount],
  );

  // Podrazumevano abecedno po firmi — mora da prati redosled sa servera
  // (app/contacts/page.tsx), inače bi strelica pokazivala pogrešnu kolonu
  const defaultSort = useMemo(() => ({ id: "company", desc: false }), []);

  const searchParams = useSearchParams();
  const page = useMemo(
    () => (searchParams.get("page") ? parseInt(searchParams.get("page")!) : 1),
    [searchParams],
  );
  const searchQuery = searchParams.get("q") ?? "";
  const urlSortingState = useMemo(() => {
    const sort = searchParams.get("sort");
    return sort
      ? [{ id: sort.split(":")[0], desc: sort.split(":")[1] === "desc" }]
      : [defaultSort];
  }, [searchParams, defaultSort]);

  const [paginationState, setPaginationState] = useState<PaginationState>({
    pageIndex: page - 1,
    pageSize: 25,
  });
  const [sortingState, setSortingState] =
    useState<SortingState>(urlSortingState);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState({});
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
    }),
    [],
  );

  const columns = useMemo(
    () => buildContactColumns({ viewer, handlers, categories }),
    [viewer, handlers, categories],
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

    // todo: allow selection across pages
    // todo: persist?
    setRowSelection({}); // reset row selection when page changes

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

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,

    pageCount: pagesCount,
    autoResetPageIndex: false,
    onPaginationChange: handlePaginationChange,

    onSortingChange: handleSortingChange,
    manualSorting: true,
    enableSorting: true,

    onColumnVisibilityChange: setColumnVisibility,

    onRowSelectionChange: setRowSelection,

    state: {
      pagination: paginationState,
      sorting: sortingState,
      columnVisibility,
      rowSelection,
    },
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
    setRowSelection({});
    router.push(`?${params.toString()}`);
  };

  const clearFilters = () => {
    const params = new URLSearchParams(searchParams);
    for (const key of ["category", "status", "assignee"]) params.delete(key);
    params.delete("page");
    setRowSelection({});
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
    <div className="space-y-1 overflow-hidden">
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
          <DropdownMenuContent align="end" className="min-w-max">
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
                    className="min-w-max"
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

      <div className="mt-2 flex min-h-8 flex-wrap items-end justify-between gap-2">
        <p className="text-end text-sm text-muted-foreground">
          Prikazano {table.getRowModel().rows.length} od {contactsCount} redova
          {table.getFilteredSelectedRowModel().rows.length > 0 &&
            ` (izabrano ${table.getFilteredSelectedRowModel().rows.length})`}
          .
        </p>

        {table.getFilteredSelectedRowModel().rows.length > 0 && (
          <ContactBulkActions
            contacts={table
              .getFilteredSelectedRowModel()
              .rows.map((x) => x.original)}
            viewer={viewer}
            campaigns={campaigns}
            onAssign={(contacts) => setAssignTarget({ kind: "bulk", contacts })}
            onEditStatus={setStatusTarget}
            onLog={(contacts) =>
              setLogTarget(
                contacts.map((c) => ({ id: c.id, name: contactName(c) })),
              )
            }
            onDone={() => table.resetRowSelection()}
          />
        )}
      </div>

      <div className="space-y-3 md:hidden">
        {table.getRowModel().rows?.length ? (
          table
            .getRowModel()
            .rows.map((row) => (
              <ContactMobileCard
                key={row.id}
                row={row}
                viewer={viewer}
                handlers={handlers}
                categories={categories}
              />
            ))
        ) : (
          <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
            No results.
          </div>
        )}
      </div>

      <Table className="hidden rounded-md border md:table">
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                return (
                  <TableHead key={header.id} className="px-4">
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
              >
                {/* Bez `capitalize`: vrednosti se prikazuju tačno onako kako
                    su unete u bazu */}
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id} className="px-4">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={columns.length} className="h-24 text-center">
                No results.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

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
              text="Prev"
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
          setAssignTarget(null);
          table.resetRowSelection();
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
          onClose={() => {
            if (logTarget.length > 1) table.resetRowSelection();
            setLogTarget(null);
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
          onClose={() => {
            if (statusTarget.length > 1) table.resetRowSelection();
            setStatusTarget(null);
          }}
        />
      )}
    </div>
  );
}
