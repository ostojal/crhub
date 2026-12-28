"use client";

import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { scheduleInboxFollowUp } from "@/lib/actions/inbox";
import type { LeadFollowUp } from "@/lib/campaigns/lead-schedule";
import { cn } from "@/lib/utils";
import { addDaysToIso } from "@/lib/dates";
import { CalendarClockIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

const QUICK = [
  { label: "+1 nedelja", next: (day: string) => addDaysToIso(day, 7) },
  { label: "+2 nedelje", next: (day: string) => addDaysToIso(day, 14) },
  { label: "+1 mesec", next: (day: string) => addDaysToIso(day, 30) },
];

// Ručno zakazivanje sledećeg follow up-a iz poruke: posle „van kancelarije”
// se izabere datum povratka i niz nastavlja tek od tog dana
export function FollowUpScheduler({
  messageId,
  followUp,
  highlight,
}: {
  messageId: number;
  followUp: LeadFollowUp;
  highlight: boolean;
}) {
  const router = useRouter();
  const [date, setDate] = useState("");
  const [isPending, startTransition] = useTransition();

  const stepLabel =
    followUp.nextStep <= followUp.totalSteps
      ? `korak ${followUp.nextStep} od ${followUp.totalSteps}`
      : null;

  const submit = () => {
    if (!date) {
      toast.error("Izaberi datum.");
      return;
    }
    startTransition(async () => {
      const result = await scheduleInboxFollowUp(messageId, date);
      if (result.ok) {
        toast.success(result.message);
        setDate("");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  };

  return (
    <section
      aria-label="Sledeći follow up"
      className={cn(
        "space-y-2 rounded-md border p-3 text-sm",
        highlight && "border-amber-500/40 bg-amber-500/5",
      )}
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <CalendarClockIcon className="size-4 text-muted-foreground" />
        <span className="font-medium">Sledeći follow up</span>
        {stepLabel && (
          <span className="text-muted-foreground">({stepLabel})</span>
        )}
        {followUp.nextSendAt && (
          <span className="tabular-nums">
            · najranije {followUp.nextSendAt}
          </span>
        )}
      </p>

      {followUp.note && (
        <p className="text-xs text-muted-foreground">{followUp.note}</p>
      )}

      {followUp.canSchedule && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              value={date}
              min={followUp.minDate}
              onChange={(e) => setDate(e.target.value)}
              aria-label="Datum od kog ide follow up"
              className="w-auto"
              disabled={isPending}
            />
            {QUICK.map((q) => (
              <Button
                key={q.label}
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={() => setDate(q.next(followUp.minDate))}
              >
                {q.label}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              onClick={submit}
              disabled={isPending || !date}
            >
              {isPending && <Spinner data-icon="inline-start" />}
              {isPending ? "Čuvanje…" : "Zakaži"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Follow up ide izabranog dana čim se otvori vreme slanja kampanje
            (ili prvog sledećeg dana za slanje). Ostali koraci posle njega idu
            po rasporedu.
          </p>
        </>
      )}
    </section>
  );
}
