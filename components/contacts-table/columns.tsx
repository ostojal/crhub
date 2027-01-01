import { ContactLink } from "@/components/contact-link";
import { CategoryBadge } from "@/components/category-badge";
import { CopyButton } from "@/components/copy-button";
import { dashValue, SortableColumnHeader } from "@/components/data-table";
import { BlockedBadge } from "@/components/contacts/blocked-badge";
import { LabelPicker } from "@/components/contacts/label-picker";
import { StatusPicker } from "@/components/contacts/status-picker";
import { Checkbox } from "@/components/ui/checkbox";
import type { ContactCategory, InterestTag, Role } from "@/lib/constants";
import type { BlocklistRow } from "@/lib/database.types";
import { formatDate } from "@/lib/dates";
import { formatPhoneNumber } from "@/lib/format";
import { ColumnDef } from "@tanstack/react-table";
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
  // Zašto na ovu adresu ne treba slati; null = može
  email_blocked?: BlocklistRow["reason"] | null;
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

// Kolone koje se podrazumevano ne prikazuju (uključuju se kroz "Kolone"):
// pozicija već stoji ispod imena, a beleška kao ikonica uz ime
export const HIDDEN_BY_DEFAULT = { job_title: false, notes: false };

type BuildColumnsOptions = {
  viewer: Extract<Role, "admin" | "editor">;
  handlers: ContactActionHandlers;
  categories: ContactCategory[];
  tags: InterestTag[];
};

export function buildContactColumns({
  viewer,
  handlers,
  categories,
  tags,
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
        aria-label="Izaberi sve na ovoj strani"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label={`Izaberi kontakt ${contactName(row.original)}`}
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
      if (!value) return dashValue(value);
      return (
        <Link
          href={`/firme/${encodeURIComponent(value)}`}
          title={value}
          className="line-clamp-2 max-w-56 min-w-32 whitespace-normal underline-offset-4 hover:underline"
        >
          {value}
        </Link>
      );
    },
  };

  const jobTitle: ColumnDef<ContactRow> = {
    id: "job_title",
    accessorKey: "job_title",
    header: ({ column }) => (
      <SortableColumnHeader column={column} title="Pozicija" />
    ),
    cell: ({ getValue }) => (
      <span className="line-clamp-2 max-w-48 min-w-28 whitespace-normal">
        {dashValue(getValue())}
      </span>
    ),
  };

  const assignee: ColumnDef<ContactRow> = {
    id: "assignee",
    accessorFn: (row) => getAssigneeName(row),
    header: "Dodeljeno",
    cell: ({ getValue }) => (
      <span className="line-clamp-2 max-w-36 min-w-20 whitespace-normal">
        {dashValue(getValue())}
      </span>
    ),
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
      // Pozicija stoji ispod imena, da tabela ne bude šira od ekrana
      cell: ({ row }) => (
        <div className="max-w-56 min-w-36 whitespace-normal">
          <span className="flex items-center gap-1.5">
            <ContactLink
              contactId={row.original.id}
              className="font-medium break-words underline-offset-4 hover:underline"
            >
              {contactName(row.original)}
            </ContactLink>
            {row.original.notes && (
              <NotebookTextIcon
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-label="Ima belešku"
              />
            )}
          </span>
          {row.original.job_title && (
            <span className="line-clamp-1 text-xs text-muted-foreground">
              {row.original.job_title}
            </span>
          )}
        </div>
      ),
    },
    company,
    {
      id: "contact_status",
      accessorFn: (row) =>
        row.contact_status?.[0]?.communication_status ?? "Nepoznat",
      header: "Status",
      cell: ({ row }) => (
        <div className="flex flex-col items-start gap-1">
          <StatusPicker
            contactId={row.original.id}
            status={row.original.contact_status?.[0]?.communication_status}
            pending={row.original.email_pending}
          />
          <BlockedBadge reason={row.original.email_blocked} />
        </div>
      ),
    },
    {
      id: "interest_tag",
      accessorFn: (row) => row.contact_status?.[0]?.interest_tag ?? null,
      header: "Interesovanje",
      cell: ({ row }) => (
        <LabelPicker
          kind="tag"
          contactIds={[row.original.id]}
          value={row.original.contact_status?.[0]?.interest_tag}
          options={tags}
          canCreate={viewer === "admin"}
        />
      ),
    },
    jobTitle,
    {
      id: "category",
      accessorKey: "category",
      header: "Kategorija",
      cell: ({ row, getValue }) => {
        const value = getValue<string | null>();
        // Podatke kontakta menja samo admin; urednik vidi oznaku
        if (viewer === "admin") {
          return (
            <LabelPicker
              kind="category"
              contactIds={[row.original.id]}
              value={value}
              options={categories}
              canCreate
            />
          );
        }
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
        <div className="flex max-w-60 items-center gap-1 lowercase">
          <span className="truncate" title={row.original.email ?? undefined}>
            {dashValue(getValue())}
          </span>
          {row.original.email && (
            <CopyButton value={row.original.email} label="Email" />
          )}
        </div>
      ),
    },
    {
      id: "phone",
      header: "Telefon",
      accessorFn: (row) => formatPhoneNumber(row.phone || row.mobile_phone),
      cell: ({ row, getValue }) => {
        const raw = row.original.phone || row.original.mobile_phone;
        return (
          <div className="flex items-center gap-1">
            {dashValue(getValue())}
            {raw && <CopyButton value={raw} label="Telefon" />}
          </div>
        );
      },
    },
    {
      id: "created_at",
      accessorFn: (row) => (row.created_at ? formatDate(row.created_at) : null),
      header: ({ column }) => (
        <SortableColumnHeader column={column} title="Dodato" />
      ),
      cell: ({ getValue }) => dashValue(getValue()),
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
    case "interest_tag":
      return "Interesovanje";
    case "notes":
      return "Beleška";
    case "assignee":
      return "Dodeljeno";
    default:
      return columnId;
  }
}
