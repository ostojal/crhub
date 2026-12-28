"use client";

import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { checkCampaignLaunch } from "@/lib/actions/campaigns";
import type { Preflight, PreflightIssue } from "@/lib/campaigns/preflight";
import { plural } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  CircleCheckIcon,
  CircleXIcon,
  LoaderCircleIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

// Provera pre pokretanja: šta zaustavlja kampanju, šta vredi pogledati i šta
// je u redu. Kampanja kreće tek na dugme u ovom prozoru.
export function LaunchDialog({
  campaignId,
  isResume,
  isLaunching,
  onLaunch,
  onClose,
}: {
  campaignId: number;
  isResume: boolean;
  isLaunching: boolean;
  onLaunch: () => void;
  onClose: () => void;
}) {
  const [result, setResult] = useState<
    { ok: true; preflight: Preflight } | { ok: false; error: string } | null
  >(null);

  const check = useCallback(
    () =>
      checkCampaignLaunch(campaignId).catch(() => ({
        ok: false as const,
        error: "Provera nije uspela. Probaj ponovo.",
      })),
    [campaignId],
  );

  useEffect(() => {
    let cancelled = false;
    check().then((value) => {
      if (!cancelled) setResult(value);
    });
    return () => {
      cancelled = true;
    };
  }, [check]);

  const preflight = result?.ok ? result.preflight : null;
  const blocked = (preflight?.blockers.length ?? 0) > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !isLaunching && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {isResume ? "Nastavi kampanju" : "Pokreni kampanju"}
          </DialogTitle>
          <DialogDescription>
            {preflight
              ? blocked
                ? "Kampanja ne može da krene dok ne ispraviš greške."
                : `Mejlove dobija ${preflight.activeLeads} ${plural(preflight.activeLeads, "lead", "leada", "leadova")}, prvi u sledećem terminu slanja.`
              : "Proveravam niz, kontakte i domene naloga."}
          </DialogDescription>
        </DialogHeader>

        {!result && (
          <p
            role="status"
            className="flex items-center gap-2 py-6 text-sm text-muted-foreground"
          >
            <LoaderCircleIcon className="size-4 animate-spin" aria-hidden />
            Provera traje nekoliko sekundi…
          </p>
        )}
        {result && !result.ok && (
          <p role="alert" className="py-4 text-sm text-destructive">
            {result.error}
          </p>
        )}

        {preflight && (
          <div className="space-y-4">
            <Issues
              title="Mora da se ispravi"
              issues={preflight.blockers}
              tone="error"
            />
            <Issues
              title="Proveri pre pokretanja"
              issues={preflight.warnings}
              tone="warning"
            />
            {preflight.passed.length > 0 && (
              <section className="space-y-1">
                <h3 className="text-sm font-medium">U redu</h3>
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {preflight.passed.map((item) => (
                    <li key={item} className="flex gap-2">
                      <CircleCheckIcon
                        className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                        aria-hidden
                      />
                      <span className="min-w-0 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        <DialogFooter>
          {result && (
            <Button
              type="button"
              variant="ghost"
              className="sm:mr-auto"
              disabled={isLaunching}
              onClick={() => {
                setResult(null);
                void check().then(setResult);
              }}
            >
              <RefreshCwIcon data-icon="inline-start" />
              Proveri ponovo
            </Button>
          )}
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={isLaunching}>
              Otkaži
            </Button>
          </DialogClose>
          <Button
            onClick={onLaunch}
            disabled={!preflight || blocked || isLaunching}
          >
            {isLaunching && <Spinner data-icon="inline-start" />}
            {isLaunching
              ? "Pokretanje…"
              : preflight && !blocked && preflight.warnings.length > 0
                ? "Pokreni svejedno"
                : isResume
                  ? "Nastavi"
                  : "Pokreni"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Issues({
  title,
  issues,
  tone,
}: {
  title: string;
  issues: PreflightIssue[];
  tone: "error" | "warning";
}) {
  if (issues.length === 0) return null;
  const Icon = tone === "error" ? CircleXIcon : TriangleAlertIcon;

  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="space-y-2">
        {issues.map((issue) => (
          <li
            key={issue.title}
            className={cn(
              "flex gap-2 rounded-lg border p-3 text-sm",
              tone === "error"
                ? "border-red-600/40 bg-red-500/10"
                : "border-amber-600/40 bg-amber-500/10",
            )}
          >
            <Icon
              className={cn(
                "mt-0.5 size-4 shrink-0",
                tone === "error"
                  ? "text-red-700 dark:text-red-400"
                  : "text-amber-700 dark:text-amber-400",
              )}
              aria-hidden
            />
            <div className="min-w-0 space-y-1 break-words">
              <p className="font-medium">{issue.title}</p>
              {issue.detail && <p>{issue.detail}</p>}
              {issue.examples && issue.examples.length > 0 && (
                <p className="text-muted-foreground">
                  Na primer: {issue.examples.join(", ")}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
