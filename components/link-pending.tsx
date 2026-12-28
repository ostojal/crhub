"use client";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { useLinkStatus } from "next/link";

// Spinner koji se pojavi čim se klikne na roditeljski <Link>, dok traje
// navigacija — trenutni feedback dok se sledeća strana učitava.
export function LinkPending({ className }: { className?: string }) {
  const { pending } = useLinkStatus();

  if (!pending) return null;

  return (
    <Spinner className={cn("ml-1 size-3.5 text-muted-foreground", className)} />
  );
}
