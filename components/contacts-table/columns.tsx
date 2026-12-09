import { CategoryBadge } from "@/components/category-badge";
import { CopyButton } from "@/components/copy-button";
import { dashValue, SortableColumnHeader } from "@/components/data-table";
import { StatusPicker } from "@/components/contacts/status-picker";
import { Checkbox } from "@/components/ui/checkbox";
import type { ContactCategory, Role } from "@/lib/constants";
import { formatPhoneNumber } from "@/lib/format";
import { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import { NotebookTextIcon } from "lucide-react";
import Link from "next/link";
import { ContactActions, type ContactActionHandlers } from "./contact-actions";

export type AssigneeOption = {
  id: number;
  full_name: string | null;
  email: string | null;
};

export type ContactAssignment = {
  user_id: number | null;
  users: { id: number; full_name: string | null } | null;
};

// Editor dobija samo id, company, job_title i dodelu — PII polja postoje
// isključivo u adminovom SELECT-u i zato su opciona
export type ContactRow = {
  id: number;
  company: string | null;
  job_title: string | null;
  assignments: ContactAssignment[];
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  mobile_phone?: string | null;
  city?: string | null;
  category?: string | null;
  notes?: string | null;
  gender?: string | null;
  vocative?: string | null;
  created_at?: string;
  contact_status?: {
    communication_status: string | null;
    interest_tag: string | null;
    updated_at: string;
  }[];
  // Kontakt ima mejl koji čeka slanje — status se prikazuje kao "Zakazano".
  // Ne dolazi iz tabele contacts, dopisuje ga stranica (app/contacts/page.tsx).
  email_pending?: boolean;
};

export function getAssigneeName(row: ContactRow): string | null {
  return row.assignments[0]?.users?.full_name ?? null;
}

export function isAssigned(row: ContactRow): boolean {
  return !!row.assignments[0]?.users;
}

export function contactName(contact: ContactRow): string {
  return (
    [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "—"
  );
}

type BuildColumnsOptions = {
  viewer: Extract<Role, "admin" | "editor">;
  handlers: ContactActionHandlers;
  categories: ContactCategory[];
};

export function buildContactColumns({
  viewer,
  handlers,
  categories,
}: BuildColumnsOptions): ColumnDef<ContactRow>[] {
  const select: ColumnDef<ContactRow> = {
    id: "select",
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected() ||
          (table.getIsSomePageRowsSelected() && "indeterminate")
        }
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="Izaberi sve"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label="Izaberi red"
      />
    ),
    enableSorting: false,
    enableHiding: false,
  };

  const company: ColumnDef<ContactRow> = {
    id: "company",
    accessorKey: "company",
    header: ({ column }) => (
      <SortableColumnHeader column={column} title="Kompanija" />
    ),
    cell: ({ getValue }) => {
      const value = getValue<string | null>();
      // Stranica firme je dostupna samo adminu
      if (viewer === "admin" && value) {
        return (
          <Link
            href={`/firme/${encodeURIComponent(value)}`}
            className="underline-offset-4 hover:underline"
          >
            {value}
          </Link>
        );
      }
      return dashValue(value);
    },
  };

  const jobTitle: ColumnDef<ContactRow> = {
    id: "job_title",
    accessorKey: "job_title",
    header: ({ column }) => (
      <SortableColumnHeader column={column} title="Pozicija" />
    ),
    cell: ({ getValue }) => dashValue(getValue()),
  };

  const assignee: ColumnDef<ContactRow> = {
    id: "assignee",
    accessorFn: (row) => getAssigneeName(row),
    header: "Dodeljeno",
    cell: ({ getValue }) => dashValue(getValue()),
  };

  const actions: ColumnDef<ContactRow> = {
    id: "actions",
    cell: ({ row }) => (
      <ContactActions
        contact={row.original}
        viewer={viewer}
        handlers={handlers}
      />
    ),
    enableSorting: false,
    enableHiding: false,
  };

  return [
    select,
    {
      id: "name",
      accessorFn: (row) =>
        [row.first_name, row.last_name].filter(Boolean).join(" "),
      header: ({ column }) => (
        <SortableColumnHeader column={column} title="Ime i Prezime" />
      ),
      cell: ({ row, cell }) => {
        return (
          <div className="flex items-center gap-2">
            <Link
              href={`/contacts/${row.original.id}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {dashValue(cell.getValue<string>())}
            </Link>
            {row.original.notes && (
              <NotebookTextIcon className="size-4 text-muted-foreground" />
            )}
          </div>
        );
      },
    },
    company,
    jobTitle,
    {
      id: "category",
      accessorKey: "category",
      header: "Kategorija",
      cell: ({ getValue }) => {
        const value = getValue<string | null>();
        const category = categories.find((c) => c.value === value);
        if (!category) {
          return <span className="text-muted-foreground">-</span>;
        }
        return <CategoryBadge category={category} />;
      },
    },
    {
      id: "email",
      accessorKey: "email",
      header: "Email",
      // lowercase poništava `capitalize` sa reda tabele — inače bi adresa
      // izgledala kao "Pera.peric@Gmail.com"
      cell: ({ row, getValue }) => (
        <div className="flex items-center gap-1 lowercase">
          {dashValue(getValue())}
          {row.original.email && (
            <CopyButton value={row.original.email} label="Email" />
          )}
        </div>
      ),
    },
    {
      id: "phone",
      header: "Telefon",
      accessorFn: (row) => formatPhoneNumber(row.phone),
      cell: ({ row, getValue }) => (
        <div className="flex items-center gap-1">
          {dashValue(getValue())}
          {row.original.phone && (
            <CopyButton value={row.original.phone} label="Telefon" />
          )}
        </div>
      ),
    },
    {
      id: "created_at",
      accessorFn: (row) =>
        row.created_at ? format(row.created_at, "dd.MM.yyyy.") : null,
      header: ({ column }) => (
        <SortableColumnHeader column={column} title="Dodato" />
      ),
      cell: ({ getValue }) => dashValue(getValue()),
    },
    {
      id: "contact_status",
      accessorFn: (row) =>
        row.contact_status?.[0]?.communication_status ?? "Nepoznat",
      header: "Status",
      cell: ({ row }) => (
        <StatusPicker
          contactId={row.original.id}
          status={row.original.contact_status?.[0]?.communication_status}
          pending={row.original.email_pending}
        />
      ),
    },
    {
      id: "notes",
      accessorKey: "notes",
      header: "Beleška",
      // Beleška ume da bude dugačka, pa red ostaje jednolinijski, a ceo tekst
      // se vidi u profilu kontakta ili kroz "Prikaži belešku" u meniju reda
      cell: ({ getValue }) => {
        const value = getValue<string | null>();
        if (!value) return <span className="text-muted-foreground">-</span>;

        return (
          <span className="block max-w-56 truncate normal-case" title={value}>
            {value}
          </span>
        );
      },
    },
    assignee,
    actions,
  ];
}

export function columnIdToLabel(columnId: string) {
  switch (columnId) {
    case "name":
      return "Ime i prezime";
    case "company":
      return "Kompanija";
    case "job_title":
      return "Pozicija";
    case "category":
      return "Kategorija";
    case "email":
      return "Email";
    case "phone":
      return "Telefon";
    case "created_at":
      return "Dodato";
    case "contact_status":
      return "Status";
    case "notes":
      return "Beleška";
    case "assignee":
      return "Dodeljeno";
    default:
      return columnId;
  }
}
