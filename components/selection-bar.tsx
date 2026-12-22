"use client";

import { Button } from "@/components/ui/button";
import { XIcon } from "lucide-react";

// Traka sa grupnim akcijama. Na telefonu stoji iznad donje navigacije, a na
// većem ekranu se zadržava ispod zaglavlja, pa je pri ruci i na dnu liste.
export function SelectionBar({
  count,
  hidden,
  onClear,
  children,
}: {
  count: number;
  // Koliko izabranih se ne vidi u trenutnom prikazu (druga strana, filter)
  hidden: number;
  onClear: () => void;
  children: React.ReactNode;
}) {
  if (count === 0) return null;

  return (
    <div
      role="region"
      aria-label="Akcije za izabrano"
      className="fixed inset-x-2 bottom-[calc(var(--bottom-nav)+0.5rem)] z-10 rounded-2xl border bg-popover p-2 shadow-lg md:sticky md:inset-x-auto md:top-16 md:bottom-auto md:my-2 md:flex md:items-center md:justify-between md:gap-3 md:shadow-md"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-1 max-md:mb-1">
        <p className="text-sm font-medium tabular-nums" aria-live="polite">
          Izabrano: {count}
          {hidden > 0 && (
            <span className="font-normal text-muted-foreground">
              {" "}
              (van ovog prikaza: {hidden})
            </span>
          )}
        </p>
        <Button size="sm" variant="ghost" onClick={onClear}>
          <XIcon data-icon="inline-start" />
          Poništi izbor
        </Button>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-0.5 md:flex-wrap md:justify-end md:overflow-visible md:pb-0">
        {children}
      </div>
    </div>
  );
}
