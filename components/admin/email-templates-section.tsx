"use client";

import {
  CampaignMailDialog,
  UseInCampaignDialog,
  type CampaignName,
} from "@/components/admin/template-campaigns";
import {
  TemplateDialog,
  type TemplateDraft,
} from "@/components/email/template-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { deleteEmailTemplate } from "@/lib/actions/email-admin";
import { MegaphoneIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

export type EmailTemplate = {
  id: number;
  name: string;
  subject: string;
  body: string;
};

export function EmailTemplatesSection({
  templates,
  campaigns,
}: {
  templates: EmailTemplate[];
  campaigns: CampaignName[];
}) {
  const [editing, setEditing] = useState<TemplateDraft | "new" | null>(null);
  const [using, setUsing] = useState<EmailTemplate | null>(null);
  const [choosingMail, setChoosingMail] = useState(false);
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
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Šabloni mejlova</CardTitle>
        <div className="flex flex-wrap gap-2">
          {campaigns.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setChoosingMail(true)}
            >
              <MegaphoneIcon data-icon="inline-start" />
              Uzmi iz kampanje
            </Button>
          )}
          <Button size="sm" onClick={() => setEditing("new")}>
            <PlusIcon data-icon="inline-start" />
            Dodaj šablon
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          U naslovu i telu možeš koristiti polja kao <code>{"{{ime}}"}</code>,{" "}
          <code>{"{{oslovljavanje}}"}</code> („Poštovani Predraže”) ili{" "}
          <code>{"{{firma}}"}</code> — otkucaj {"{{"} u editoru za listu. Pri
          izboru šablona se zamenjuju podacima kontakta. Isti šabloni se biraju
          i u nizu mejlova svake kampanje.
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
                    title="Koristi u kampanji"
                    aria-label={`Koristi šablon ${template.name} u kampanji`}
                    onClick={() => setUsing(template)}
                  >
                    <MegaphoneIcon className="size-4" />
                  </Button>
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
          // Tekst iz kampanje može i da osveži postojeći šablon
          existing={
            editing !== "new" && editing.id === undefined ? templates : []
          }
          onClose={() => setEditing(null)}
        />
      )}
      {using && (
        <UseInCampaignDialog
          template={using}
          campaigns={campaigns}
          onClose={() => setUsing(null)}
        />
      )}
      {choosingMail && (
        <CampaignMailDialog
          campaigns={campaigns}
          onPick={(mail) => {
            setChoosingMail(false);
            setEditing(mail);
          }}
          onClose={() => setChoosingMail(false)}
        />
      )}
    </Card>
  );
}
