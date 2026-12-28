"use client";

import { Spinner } from "@/components/ui/spinner";
import { DiscardDialog } from "@/components/discard-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  deleteEmailTemplate,
  saveEmailTemplate,
} from "@/lib/actions/email-admin";
import { isEmptyHtml } from "@/lib/email/html";
import { PLACEHOLDER_TOKENS } from "@/lib/email/placeholders";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

export type EmailTemplate = {
  id: number;
  name: string;
  subject: string;
  body: string;
};

const TEMPLATE_FIELDS = placeholderOptions(PLACEHOLDER_TOKENS);

export function EmailTemplatesSection({
  templates,
}: {
  templates: EmailTemplate[];
}) {
  const [editing, setEditing] = useState<EmailTemplate | "new" | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleDelete = (id: number, name: string) => {
    if (!window.confirm(`Obrisati šablon „${name}”? Ovo ne može da se vrati.`))
      return;
    startTransition(async () => {
      const result = await deleteEmailTemplate(id);

      if (result.ok) toast.success(result.message);
      else toast.error(result.error);
    });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <CardTitle>Šabloni mejlova</CardTitle>
        <Button size="sm" onClick={() => setEditing("new")}>
          <PlusIcon data-icon="inline-start" />
          Dodaj šablon
        </Button>
      </CardHeader>

      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          U naslovu i telu možeš koristiti polja kao <code>{"{{ime}}"}</code>,{" "}
          <code>{"{{oslovljavanje}}"}</code> („Poštovani Predraže”) ili{" "}
          <code>{"{{firma}}"}</code> — otkucaj {"{{"} u editoru za listu. Pri
          izboru šablona se zamenjuju podacima kontakta.
        </p>

        {templates.length === 0 ? (
          <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">
            Još nema šablona.
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {templates.map((template) => (
              <li
                key={template.id}
                className="flex items-start justify-between gap-3 p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium break-words">{template.name}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {template.subject}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Izmeni šablon ${template.name}`}
                    onClick={() => setEditing(template)}
                  >
                    <PencilIcon className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Obriši šablon ${template.name}`}
                    disabled={isPending}
                    onClick={() => handleDelete(template.id, template.name)}
                  >
                    <Trash2Icon className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      {editing && (
        <TemplateDialog
          template={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

function TemplateDialog({
  template,
  onClose,
}: {
  template: EmailTemplate | null;
  onClose: () => void;
}) {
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    startTransition(async () => {
      const result = await saveEmailTemplate({
        ...(template && { id: template.id }),
        name: String(form.get("name") ?? ""),
        subject,
        body,
      });

      if (result.ok) {
        toast.success(result.message);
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
            {template ? "Izmeni šablon" : "Novi šablon"}
          </DialogTitle>
          <DialogDescription>
            Otkucaj {"{{"} u naslovu ili tekstu da ubaciš polje (ime,
            oslovljavanje po padežu, firma…).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="template-name">Naziv šablona</Label>
            <Input
              id="template-name"
              name="name"
              required
              defaultValue={template?.name}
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
