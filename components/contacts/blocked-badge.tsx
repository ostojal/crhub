import type { BlocklistRow } from "@/lib/database.types";
import { cn } from "@/lib/utils";
import { BanIcon } from "lucide-react";

type Reason = BlocklistRow["reason"];

const TEXT: Record<Reason, { label: string; title: string }> = {
  bounce: {
    label: "Mejl ne stiže",
    title:
      "Raniji mejl na ovu adresu je trajno odbijen, pa je adresa na listi blokiranih.",
  },
  unsubscribe: {
    label: "Odjavljen",
    title: "Primalac je tražio da mu se više ne šalje.",
  },
  manual: {
    label: "Blokirana adresa",
    title: "Adresu je neko iz tima stavio na listu blokiranih.",
  },
};

export function blockedText(reason: Reason) {
  return TEXT[reason];
}

// Vidi se uz status, u svim listama: na ovu adresu ne treba slati
export function BlockedBadge({
  reason,
  className,
}: {
  reason: Reason | null | undefined;
  className?: string;
}) {
  if (!reason) return null;
  const { label, title } = TEXT[reason];

  return (
    <span
      title={title}
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-full border border-red-600/40 bg-red-500/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-red-700 dark:text-red-400",
        className,
      )}
    >
      <BanIcon className="size-3" aria-hidden />
      {label}
    </span>
  );
}
