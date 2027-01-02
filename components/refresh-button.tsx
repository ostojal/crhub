"use client";

import { refreshNotifications } from "@/components/notifications/notifications-provider";
import { Button } from "@/components/ui/button";
import { useProgress } from "@/lib/progress";
import type { NotificationsPayload } from "@/lib/types";
import { hasUnsavedChanges } from "@/lib/use-unsaved-changes";
import { cn } from "@/lib/utils";
import { RefreshCwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

// Otvorena strana se sama osvežava ovoliko često
const AUTO_MS = 30_000;
const TICK_MS = 5_000;
// Prikaz stariji od ovoga je iz memorije pretraživača (staleTimes u
// next.config.ts): vidi se odmah, a novo stanje stiže za njim
const CACHED_MS = 5_000;

// Kada je koji prikaz strane stigao sa servera. Broji sat ovog uređaja, pa ne
// smeta ako se on razlikuje od serverskog.
const arrivedAt = new Map<string, number>();
const REMEMBERED = 100;

function arrival(stamp: string): number {
  const known = arrivedAt.get(stamp);
  if (known !== undefined) return known;
  const now = Date.now();
  arrivedAt.set(stamp, now);
  if (arrivedAt.size > REMEMBERED) {
    const [oldest] = arrivedAt.keys();
    arrivedAt.delete(oldest);
  }
  return now;
}

// Započet tekst i otvoren dijalog ili meni se ne prekidaju
export function isBusy(): boolean {
  return (
    hasUnsavedChanges() ||
    document.querySelector(
      "[role=dialog],[role=alertdialog],[role=menu],[role=listbox]",
    ) !== null
  );
}

// Dugme "Osveži" sa vremenom poslednjeg učitavanja; uz `auto` se strana sama
// osvežava dok je na ekranu. Koristi se kroz PageRefresh.
export function RefreshButton({
  stamp,
  time,
  auto,
  className,
}: {
  // Oznaka prikaza: nova pri svakom učitavanju sa servera
  stamp: string;
  time: string;
  auto: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [manual, setManual] = useState(false);
  // Osvežavanje u pozadini vrti samo ikonicu, bez trake na vrhu
  useProgress(manual && isPending);

  useEffect(() => {
    const arrived = arrival(stamp);
    if (!auto) return;

    let lastTry = 0;
    let checking = false;
    let left = false;

    const refreshIfOlder = async (limit: number) => {
      if (checking || document.visibilityState !== "visible" || isBusy()) {
        return;
      }
      if (Date.now() - Math.max(arrived, lastTry) < limit) return;

      checking = true;
      lastTry = Date.now();
      try {
        // Kad osvežavanje ne uspe, Next ponovo otvara celu stranu, a bez baze
        // ili sesije server vraća na početnu. Zato se prvo proverava da li
        // server odgovara; usput stižu i novi brojači.
        const response = await fetch("/api/notifications", {
          cache: "no-store",
        });
        if (!response.ok) return;
        const payload = (await response.json()) as NotificationsPayload;
        if (left || isBusy()) return;
        refreshNotifications(payload);
        setManual(false);
        startTransition(() => router.refresh());
      } catch {
        // Bez mreže ostaje postojeći prikaz; sledeći krug pokušava opet
      } finally {
        checking = false;
      }
    };

    const onTick = () => void refreshIfOlder(AUTO_MS);
    const onReturn = () => void refreshIfOlder(CACHED_MS);

    onReturn();
    const timer = window.setInterval(onTick, TICK_MS);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      left = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [auto, stamp, router]);

  const refresh = () => {
    setManual(true);
    startTransition(() => router.refresh());
    refreshNotifications();
  };

  return (
    <div
      data-page-refresh
      data-auto-refresh={auto || undefined}
      className={cn("flex shrink-0 items-center gap-2", className)}
    >
      <span className="text-xs text-muted-foreground tabular-nums">
        Osveženo u {time}
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={refresh}
        disabled={isPending && manual}
        title={
          auto
            ? "Strana se i sama osvežava na 30 sekundi"
            : "Učitaj novo stanje"
        }
      >
        <RefreshCwIcon
          data-icon="inline-start"
          className={cn(isPending && "animate-spin")}
        />
        Osveži
      </Button>
    </div>
  );
}
