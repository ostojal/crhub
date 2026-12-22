import { blockedText } from "@/components/contacts/blocked-badge";
import { Checkbox } from "@/components/ui/checkbox";
import type { BlocklistRow } from "@/lib/database.types";
import { formatDate } from "@/lib/dates";
import { BanIcon } from "lucide-react";

// Upozorenje pre ručnog slanja na blokiranu adresu; bez štikliranja se ne
// šalje
export function BlockedNotice({
  reason,
  since,
  confirmed,
  onConfirm,
}: {
  reason: BlocklistRow["reason"];
  since: string;
  confirmed: boolean;
  onConfirm: (confirmed: boolean) => void;
}) {
  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-red-600/40 bg-red-500/10 p-3 text-sm"
    >
      <p className="flex gap-2">
        <BanIcon
          className="mt-0.5 size-4 shrink-0 text-red-700 dark:text-red-400"
          aria-hidden
        />
        <span>
          {blockedText(reason).title} Na listi je od {formatDate(since)}
        </span>
      </p>
      <label className="flex cursor-pointer items-center gap-2 font-medium pointer-coarse:min-h-10">
        <Checkbox
          checked={confirmed}
          onCheckedChange={(value) => onConfirm(value === true)}
        />
        Pošalji svejedno
      </label>
    </div>
  );
}
