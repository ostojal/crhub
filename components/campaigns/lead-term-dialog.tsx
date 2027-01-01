"use client";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import {
  clearCampaignLeadsTerm,
  scheduleCampaignLeads,
} from "@/lib/actions/campaigns";
import { formatWindowMinutes } from "@/lib/campaigns/constants";
import { parseTerm, type SetTerm } from "@/lib/campaigns/lead-term";
import { zonedIsoDay, type SendWindow } from "@/lib/campaigns/time";
import { plural } from "@/lib/dates";
import type { ActionResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

export type TermTarget = {
  ids: number[];
  // Jedan lead se zove imenom; za više njih piše broj
  name: string | null;
  // Postojeći termin; null = nema ga (ili ih je više, pa se ne zna)
  term: SetTerm | null;
  // Nudi i uklanjanje termina
  clearable: boolean;
};

// Datum ili raspon datuma za sledeći mejl izabranih leadova
export function LeadTermDialog({
  campaignId,
  sendWindow,
  target,
  onClose,
  onSaved,
}: {
  campaignId: number;
  sendWindow: SendWindow;
  target: TermTarget;
  onClose: () => void;
  onSaved: () => void;
}) {
  const router = useRouter();
  const { term } = target;
  const today = zonedIsoDay(new Date(), sendWindow.timezone);
  const [isRange, setIsRange] = useState(
    !!term && term.send_from !== term.send_until,
  );
  // Raspon koji je već počeo se nastavlja od danas
  const [from, setFrom] = useState(
    term ? (term.send_from > today ? term.send_from : today) : "",
  );
  const [until, setUntil] = useState(term?.send_until ?? "");
  const [anyDay, setAnyDay] = useState(isRange && !!term?.send_any_day);
  const [isPending, startTransition] = useTransition();

  const count = target.ids.length;
  const input = { from, until: isRange ? until : from, anyDay };
  const complete = !!from && (!isRange || !!until);
  const parsed = complete ? parseTerm(sendWindow, input) : null;

  const run = (action: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.message);
      router.refresh();
      onSaved();
      onClose();
    });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Termin slanja</DialogTitle>
          <DialogDescription className="break-words">
            {target.name ??
              `${count} ${plural(count, "izabran lead", "izabrana leada", "izabranih leadova")}`}
            . Sledeći mejl ide u ovom terminu umesto po rasporedu kampanje.
          </DialogDescription>
        </DialogHeader>

        <form
          id="lead-term"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            run(() => scheduleCampaignLeads(campaignId, target.ids, input));
          }}
        >
          <div
            role="group"
            aria-label="Vrsta termina"
            className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
          >
            {[
              { range: false, label: "Datum" },
              { range: true, label: "Raspon datuma" },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={isRange === option.range}
                onClick={() => setIsRange(option.range)}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-2.5",
                  isRange === option.range
                    ? "bg-background font-medium shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className={cn("grid gap-4", isRange && "sm:grid-cols-2")}>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="term-from">{isRange ? "Od" : "Datum"}</Label>
              <Input
                id="term-from"
                type="date"
                min={today}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                required
              />
            </div>
            {isRange && (
              <div className="min-w-0 space-y-2">
                <Label htmlFor="term-until">Do</Label>
                <Input
                  id="term-until"
                  type="date"
                  min={from || today}
                  value={until}
                  onChange={(e) => setUntil(e.target.value)}
                  required
                />
              </div>
            )}
          </div>

          {isRange && (
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={anyDay}
                onCheckedChange={(value) => setAnyDay(value === true)}
              />
              <span>
                Šalji i danima kada kampanja inače ne šalje
                <span className="block text-muted-foreground">
                  Isključeno: u rasponu se koriste samo dani slanja iz
                  podešavanja kampanje.
                </span>
              </span>
            </label>
          )}

          <div
            className="space-y-1 rounded-md bg-muted px-3 py-2 text-sm"
            aria-live="polite"
          >
            {parsed && !parsed.ok ? (
              <p className="text-destructive">{parsed.error}</p>
            ) : (
              <p>
                {parsed && count > 1 && parsed.days.length > 1
                  ? `Raspoređuje se ravnomerno na ${parsed.days.length} ${plural(parsed.days.length, "dan", "dana", "dana")}, `
                  : "Mejl ide "}
                između {formatWindowMinutes(sendWindow.window_start)} i{" "}
                {formatWindowMinutes(sendWindow.window_end)}.
              </p>
            )}
            <p className="text-muted-foreground">
              Važi samo za sledeći mejl; ostali koraci idu po nizu. Ako u
              terminu ne ode (dnevni limit, pauza kampanje), ide po rasporedu.
            </p>
          </div>
        </form>

        <DialogFooter>
          {target.clearable && (
            <Button
              type="button"
              variant="ghost"
              className="sm:mr-auto"
              disabled={isPending}
              onClick={() =>
                run(() => clearCampaignLeadsTerm(campaignId, target.ids))
              }
            >
              Ukloni termin
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Otkaži
          </Button>
          <Button
            type="submit"
            form="lead-term"
            disabled={isPending || !parsed?.ok}
          >
            {isPending && <Spinner data-icon="inline-start" />}
            {isPending ? "Čuvanje…" : "Zakaži"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
