"use client";

import { StatusBadge } from "@/components/status-badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { updateContactsStatus } from "@/lib/actions/contacts";
import { COMMUNICATION_STATUSES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";

// Klik na status otvara listu svih statusa — brza izmena jednog kontakta bez
// dijaloga. Oznaka interesa ostaje netaknuta (menja se kroz "Promeni status").
// Novi status se prikazuje odmah; ako upis ne uspe, vraća se stari.
export function StatusPicker({
  contactId,
  status,
  pending,
  className,
}: {
  contactId: number;
  status: string | null | undefined;
  pending?: boolean;
  className?: string;
}) {
  const current = status || COMMUNICATION_STATUSES[0];
  const [shown, setShown] = useOptimistic(current);
  const [isPending, startTransition] = useTransition();

  const change = (next: string) => {
    if (next === shown) return;
    startTransition(async () => {
      setShown(next);
      const result = await updateContactsStatus([contactId], next, undefined);
      if (!result.ok) toast.error(result.error);
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "group/status inline-flex w-fit cursor-pointer items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-wait",
          isPending && "opacity-60",
          className,
        )}
        disabled={isPending}
        aria-label={`Status: ${shown}. Klikni za izmenu.`}
        title="Promeni status"
      >
        {/* Strelica je u okviru i uvek vidljiva: na telefonu nema prelaska
            mišem, a ovako kolona nema ni praznog prostora */}
        <StatusBadge
          status={shown}
          pending={pending}
          className="pr-1.5 transition-shadow group-hover/status:shadow-sm pointer-coarse:py-1.5"
        >
          <ChevronDownIcon aria-hidden className="ml-0.5 size-3 opacity-60" />
        </StatusBadge>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-max">
        <DropdownMenuLabel className="text-xs text-muted-foreground">
          Promeni status
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup value={shown} onValueChange={change}>
          {COMMUNICATION_STATUSES.map((value) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <StatusBadge status={value} />
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
