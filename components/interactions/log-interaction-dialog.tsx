"use client";

import { Spinner } from "@/components/ui/spinner";
import { ContactNames } from "@/components/contact-names";
import {
  InterestTagField,
  KEEP_TAG,
  useInterestTag,
} from "@/components/contacts/interest-tag-field";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { logInteractions } from "@/lib/actions/interactions";
import {
  COMMUNICATION_STATUSES,
  INTERACTION_TYPE_LABELS,
  INTERACTION_TYPES,
  NOTE_TYPE,
  type InterestTag,
} from "@/lib/constants";
import { useState, useTransition } from "react";
import { toast } from "sonner";

export type LogContact = { id: number; name: string };

// Renderuje se uslovno (kad je otvoren) da stanje uvek krene sveže;
// radi i za jedan i za više kontakata odjednom
export function LogInteractionDialog({
  contacts,
  defaultType,
  tags,
  canCreateTag,
  onClose,
  onSaved,
}: {
  contacts: LogContact[];
  // Podsetnik za poziv otvara dijalog sa već izabranim tipom
  defaultType?: string;
  tags: InterestTag[];
  canCreateTag: boolean;
  onClose: () => void;
  // Samo kad je upis uspeo (izbor u tabeli se tada poništava)
  onSaved?: () => void;
}) {
  const [type, setType] = useState<string>(defaultType ?? INTERACTION_TYPES[0]);
  const [status, setStatus] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const tag = useInterestTag(KEEP_TAG);
  const [isPending, startTransition] = useTransition();

  const isBulk = contacts.length > 1;
  // Beleška nije kontaktiranje: ne menja status ni oznaku interesovanja, pa
  // se ta polja i ne prikazuju
  const isNote = type === NOTE_TYPE;

  const handleSubmit = () => {
    startTransition(async () => {
      // Beleška ne menja oznaku, pa se ni nova ne pravi
      const chosen = isNote
        ? { ok: true as const, value: undefined }
        : await tag.resolve();
      if (!chosen.ok) {
        toast.error(chosen.error);
        return;
      }
      const result = await logInteractions(
        contacts.map((c) => c.id),
        {
          type,
          notes,
          newStatus: status ?? undefined,
          interestTag: chosen.value ?? undefined,
        },
      );

      if (result.ok) {
        toast.success(result.message);
        onSaved?.();
        onClose();
      } else {
        toast.error(result.error);
      }
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isNote
              ? isBulk
                ? `Dodaj belešku (${contacts.length})`
                : "Dodaj belešku"
              : isBulk
                ? `Evidentiraj kontaktiranje (${contacts.length})`
                : "Evidentiraj kontaktiranje"}
          </DialogTitle>
          <DialogDescription>
            <ContactNames contacts={contacts} />
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="interaction-type">Tip</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger id="interaction-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INTERACTION_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {INTERACTION_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isNote ? (
            <p className="text-sm text-muted-foreground">
              Beleška se upisuje u istoriju kontakta, ali se ne broji kao
              kontaktiranje i ne menja status.
            </p>
          ) : (
            <fieldset>
              <legend className="mb-1 text-sm font-medium">
                Novi status kontakta
              </legend>
              <div className="grid grid-cols-1 min-[400px]:grid-cols-2">
                {COMMUNICATION_STATUSES.map((s) => (
                  <label
                    key={s}
                    className="flex cursor-pointer items-center gap-2 py-1 text-sm pointer-coarse:min-h-10"
                  >
                    <input
                      type="radio"
                      name="interaction-status"
                      value={s}
                      checked={status === s}
                      onChange={() => setStatus(s)}
                      className="size-4 accent-primary"
                    />
                    {s}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="space-y-2">
            <Label htmlFor="interaction-notes">
              {isNote ? "Beleška" : "Beleške"}
            </Label>
            <Textarea
              id="interaction-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Šta je dogovoreno, utisci..."
              rows={3}
            />
          </div>

          {!isNote && (
            <InterestTagField
              id="interaction-tag"
              field={tag.field}
              tags={tags}
              canCreate={canCreateTag}
              allowKeep
            />
          )}
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Otkaži
            </Button>
          </DialogClose>
          <Button
            onClick={handleSubmit}
            disabled={
              isPending || (isNote ? notes.trim() === "" : tag.incomplete)
            }
          >
            {isPending && <Spinner data-icon="inline-start" />}
            {isPending ? "Čuvanje..." : "Sačuvaj"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
