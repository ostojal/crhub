"use client";

import { DiscardDialog } from "@/components/discard-dialog";
import { Button } from "@/components/ui/button";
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
import {
  PlaceholderInput,
  placeholderOptions,
} from "@/components/ui/placeholder-autocomplete";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { saveEmailTemplate } from "@/lib/actions/email-admin";
import { campaignOnlyParts } from "@/lib/campaigns/render";
import { htmlToText, isEmptyHtml } from "@/lib/email/html";
import { PLACEHOLDER_TOKENS } from "@/lib/email/placeholders";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { useMemo, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

// Bez `id` je nov šablon; tekst tada može da stigne iz kampanje
export type TemplateDraft = {
  id?: number;
  name: string;
  subject: string;
  body: string;
};

const TEMPLATE_FIELDS = placeholderOptions(PLACEHOLDER_TOKENS);
const NEW = "new";

export function TemplateDialog({
  template,
  existing = [],
  onClose,
  onSaved,
}: {
  template: TemplateDraft | null;
  // Šabloni koje novi tekst može da zameni, umesto da se pravi još jedan
  existing?: { id: number; name: string }[];
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [target, setTarget] = useState(NEW);
  const [name, setName] = useState(template?.name ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [isPending, startTransition] = useTransition();
  const [discarding, setDiscarding] = useState(false);
  const dirty =
    body !== (template?.body ?? "") || subject !== (template?.subject ?? "");
  useUnsavedChanges(dirty);
  const requestClose = () => {
    if (dirty && !isPending) setDiscarding(true);
    else onClose();
  };

  const campaignOnly = useMemo(
    () => campaignOnlyParts(`${subject}\n${htmlToText(body)}`),
    [subject, body],
  );

  const handleTarget = (value: string) => {
    setTarget(value);
    setName(
      existing.find((t) => String(t.id) === value)?.name ??
        template?.name ??
        "",
    );
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const id = target === NEW ? template?.id : Number(target);

    startTransition(async () => {
      const result = await saveEmailTemplate({
        ...(id !== undefined && { id }),
        name,
        subject,
        body,
      });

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
    <Dialog open onOpenChange={(open) => !open && requestClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {template?.id !== undefined ? "Izmeni šablon" : "Novi šablon"}
          </DialogTitle>
          <DialogDescription>
            Otkucaj {"{{"} u naslovu ili tekstu da ubaciš polje (ime,
            oslovljavanje po padežu, firma…).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {existing.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="template-target">Sačuvaj kao</Label>
              <Select value={target} onValueChange={handleTarget}>
                <SelectTrigger id="template-target" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NEW}>Novi šablon</SelectItem>
                  {existing.map((t) => (
                    <SelectItem key={t.id} value={String(t.id)}>
                      Zameni „{t.name}”
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="template-name">Naziv šablona</Label>
            <Input
              id="template-name"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Prvi kontakt"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="template-subject">Naslov mejla</Label>
            <PlaceholderInput
              id="template-subject"
              value={subject}
              onChange={setSubject}
              options={TEMPLATE_FIELDS}
              required
              placeholder="Saradnja sa {{firma}}"
            />
          </div>

          <div className="space-y-2">
            <Label>Telo mejla</Label>
            <RichTextEditor
              defaultValue={template?.body ?? ""}
              onChange={setBody}
              ariaLabel="Telo mejla"
              placeholder="{{oslovljavanje}}, …"
              minHeight="16rem"
              placeholders={TEMPLATE_FIELDS}
            />
          </div>

          {campaignOnly.length > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <p>
                Ovo se popunjava samo u kampanjama, a u običnom mejlu ostaje
                ovako kako piše:
              </p>
              <p className="mt-1 font-mono text-xs break-words">
                {campaignOnly.join("  ")}
              </p>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={requestClose}>
              Otkaži
            </Button>
            <Button type="submit" disabled={isPending || isEmptyHtml(body)}>
              {isPending && <Spinner data-icon="inline-start" />}
              {isPending ? "Čuvanje…" : "Sačuvaj"}
            </Button>
          </DialogFooter>
        </form>

        <DiscardDialog
          open={discarding}
          title="Odbaciti izmene šablona?"
          description="Šablon nije sačuvan. Ako zatvoriš, izmene su izgubljene."
          onCancel={() => setDiscarding(false)}
          onConfirm={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}
