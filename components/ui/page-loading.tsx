import { KeepProgress } from "@/components/progress-bar";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

// Kružić sa tekstom, za deo strane koji se još učitava
export function SectionLoading({ className }: { className?: string }) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground",
        className,
      )}
    >
      <KeepProgress />
      <Spinner className="size-5" />
      Učitavanje…
    </div>
  );
}

// Skeleton koji Next prikaže odmah po kliku na link (preko loading.tsx), dok se
// dinamička strana renderuje na serveru — daje trenutni vizuelni feedback.
export function PageLoading({ rows = 6 }: { rows?: number }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <div className="mb-6 flex h-7 items-center justify-between gap-4">
        <div className="h-7 w-40 animate-pulse rounded bg-foreground/10" />
        <SectionLoading className="py-0" />
      </div>
      <div className="space-y-3" aria-hidden>
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="h-14 animate-pulse rounded-md border bg-foreground/5"
          />
        ))}
      </div>
    </div>
  );
}
