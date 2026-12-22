"use client";

import type { Column } from "@tanstack/react-table";
import { ChevronDown, ChevronsUpDown, ChevronUp } from "lucide-react";
import { Button } from "./ui/button";

// Prazna vrednost u ćeliji — koristi se u definicijama kolona umesto ranijeg
// `cell.getValue() ? ... : "-"` pristupa koji je gutao action/checkbox kolone
export function dashValue(value: unknown): React.ReactNode {
  if (value === null || value === undefined || value === "") {
    return <span className="text-muted-foreground">-</span>;
  }
  return value as React.ReactNode;
}

export function SortableColumnHeader<TData>({
  column,
  title,
}: {
  column: Column<TData, unknown>;
  title: string;
}) {
  return (
    <Button
      variant="ghost"
      onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      className="w-full justify-between"
    >
      {title}
      {column.getIsSorted() === "asc" ? (
        <ChevronUp className="ml-2 size-4" />
      ) : column.getIsSorted() === "desc" ? (
        <ChevronDown className="ml-2 size-4" />
      ) : (
        <ChevronsUpDown className="ml-2 size-4 text-muted-foreground/70" />
      )}
    </Button>
  );
}
