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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { removePartnership, savePartnership } from "@/lib/actions/companies";
import { CURRENCIES, STAGE_LABELS, STAGES } from "@/lib/companies/stages";
import type { Currency, PartnershipStage } from "@/lib/database.types";
import type { ActionResult } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

export type Partnership = {
  stage: PartnershipStage;
  value: number | null;
  currency: Currency;
  notes: string | null;
};

// "1.500,50", "1500.5" i "1 500" su ispravni unosi; undefined = nije broj
function parseMoney(text: string): number | null | undefined {
  const clean = text.replace(/\s/g, "");
  if (!clean) return null;
  const normalized = clean.includes(",")
    ? clean.replace(/\./g, "").replace(",", ".")
    : // Tačka ispred tačno tri cifre razdvaja hiljade ("1.500")
      clean.replace(/\.(?=\d{3}(\.|$))/g, "");
  return /^\d+(\.\d{1,2})?$/.test(normalized) ? Number(normalized) : undefined;
}

// Renderuje se uslovno (kad je otvoren) da polja uvek krenu sveža
export function PartnershipDialog({
  projectId,
  company,
  partnership,
  onClose,
}: {
  projectId: number;
  company: { id: number; name: string };
  // null = firma još nije na tabli
  partnership: Partnership | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [stage, setStage] = useState<PartnershipStage>(
    partnership?.stage ?? "potential",
  );
  const [value, setValue] = useState(
    partnership?.value != null
      ? String(partnership.value).replace(".", ",")
      : "",
  );
  const [currency, setCurrency] = useState<Currency>(
    partnership?.currency ?? "EUR",
  );
  const [notes, setNotes] = useState(partnership?.notes ?? "");
  const [isPending, startTransition] = useTransition();
  const amount = parseMoney(value);

  const finish = (result: ActionResult) => {
    if (result.ok) {
      toast.success(result.message);
      onClose();
      router.refresh();
    } else {
      toast.error(result.error);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{company.name}</DialogTitle>
          <DialogDescription>
            Faza i vrednost partnerstva na aktivnom projektu.
          </DialogDescription>
        </DialogHeader>

        <form
          id="partnership-form"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (amount === undefined) return;
            startTransition(async () =>
              finish(
                await savePartnership(projectId, company.id, {
                  stage,
                  value: amount,
                  currency,
                  notes,
                }),
              ),
            );
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="partnership-stage">Faza</Label>
            <Select
              value={stage}
              onValueChange={(next) => setStage(next as PartnershipStage)}
            >
              <SelectTrigger id="partnership-stage" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STAGES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {STAGE_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="partnership-value">Vrednost (nije obavezno)</Label>
            <div className="flex gap-2">
              <Input
                id="partnership-value"
                inputMode="decimal"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="npr. 1.500"
                aria-invalid={amount === undefined}
                aria-describedby={
                  amount === undefined ? "partnership-value-error" : undefined
                }
              />
              <Select
                value={currency}
                onValueChange={(next) => setCurrency(next as Currency)}
              >
                <SelectTrigger className="w-24 shrink-0" aria-label="Valuta">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {amount === undefined && (
              <p
                id="partnership-value-error"
                className="text-sm text-destructive"
              >
                Upiši samo broj, na primer 1500 ili 1.500,50.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="partnership-notes">Beleška</Label>
            <Textarea
              id="partnership-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Šta je dogovoreno, sledeći korak…"
              maxLength={2000}
              rows={3}
            />
          </div>
        </form>

        <DialogFooter>
          {partnership && (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive sm:mr-auto"
              disabled={isPending}
              onClick={() =>
                startTransition(async () =>
                  finish(await removePartnership(projectId, company.id)),
                )
              }
            >
              Skini sa table
            </Button>
          )}
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Otkaži
            </Button>
          </DialogClose>
          <Button
            type="submit"
            form="partnership-form"
            disabled={isPending || amount === undefined}
          >
            {isPending && <Spinner data-icon="inline-start" />}
            {isPending
              ? "Čuvanje…"
              : partnership
                ? "Sačuvaj"
                : "Dodaj na tablu"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
