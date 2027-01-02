"use client";

import { CampaignStatusBadge } from "@/components/campaigns/status-badges";
import type { TemplateDraft } from "@/components/email/template-dialog";
import { LinkPending } from "@/components/link-pending";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Spinner } from "@/components/ui/spinner";
import { createCampaign, getCampaignMails } from "@/lib/actions/campaigns";
import type { CampaignStatus, StepVariant } from "@/lib/database.types";
import { htmlToText, isEmptyHtml } from "@/lib/email/html";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

export type CampaignName = { id: number; name: string; status: CampaignStatus };

// Otvara niz kampanje sa šablonom u njemu; tamo se bira gde ide i čuva
const sequenceHref = (campaignId: number, templateId: number) =>
  `/kampanje/${campaignId}?tab=sekvenca&sablon=${templateId}`;

export function UseInCampaignDialog({
  template,
  campaigns,
  onClose,
}: {
  template: { id: number; name: string };
  campaigns: CampaignName[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [isPending, startTransition] = useTransition();

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await createCampaign(name);
      if (result.ok) router.push(sequenceHref(result.id, template.id));
      else toast.error(result.error);
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Koristi „{template.name}” u kampanji</DialogTitle>
          <DialogDescription>
            Otvara se niz mejlova izabrane kampanje. Ništa se ne menja dok tamo
            ne sačuvaš niz.
          </DialogDescription>
        </DialogHeader>

        {campaigns.length > 0 && (
          <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
            {campaigns.map((campaign) => (
              <li key={campaign.id}>
                <Link
                  href={sequenceHref(campaign.id, template.id)}
                  className="flex items-center justify-between gap-3 p-3 text-sm hover:bg-muted"
                >
                  <span className="min-w-0 font-medium break-words">
                    {campaign.name}
                    <LinkPending className="inline" />
                  </span>
                  <CampaignStatusBadge status={campaign.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={handleCreate} className="space-y-2">
          <Label htmlFor="template-campaign">Nova kampanja</Label>
          <div className="flex gap-2">
            <Input
              id="template-campaign"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="npr. Sponzori — prvi talas"
            />
            <Button type="submit" variant="outline" disabled={isPending}>
              {isPending && <Spinner data-icon="inline-start" />}
              Napravi
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Mejl iz kampanje kao početak novog šablona
export function CampaignMailDialog({
  campaigns,
  onPick,
  onClose,
}: {
  campaigns: CampaignName[];
  onPick: (mail: TemplateDraft) => void;
  onClose: () => void;
}) {
  const [campaignId, setCampaignId] = useState(String(campaigns[0].id));
  const [loaded, setLoaded] = useState<{
    id: string;
    steps: StepVariant[][];
    error?: string;
  } | null>(null);

  useEffect(() => {
    let current = true;
    getCampaignMails(Number(campaignId))
      .catch(() => ({ ok: false as const, error: "Greška pri učitavanju." }))
      .then((result) => {
        if (!current) return;
        setLoaded(
          result.ok
            ? { id: campaignId, steps: result.steps }
            : { id: campaignId, steps: [], error: result.error },
        );
      });
    return () => {
      current = false;
    };
  }, [campaignId]);

  const campaign = campaigns.find((c) => String(c.id) === campaignId);
  const isLoading = loaded?.id !== campaignId;
  const firstSubject = loaded?.steps[0]?.[0]?.subject ?? "";
  const mails = (loaded?.steps ?? []).flatMap((variants, step) =>
    variants
      .map((variant, index) => ({
        ...variant,
        title:
          variants.length > 1
            ? `Korak ${step + 1}, varijanta ${"ABCDE"[index]}`
            : `Korak ${step + 1}`,
        // Odgovor u istoj niti nema svoj naslov, a šablon mora da ga ima
        subject: variant.subject || firstSubject,
      }))
      .filter((mail) => !isEmptyHtml(mail.body)),
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Šablon iz kampanje</DialogTitle>
          <DialogDescription>
            Izaberi mejl. Kampanja ostaje ista, a tekst možeš da doteraš pre
            čuvanja.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="mail-campaign">Kampanja</Label>
          <Select value={campaignId} onValueChange={setCampaignId}>
            <SelectTrigger id="mail-campaign" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {campaigns.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {isLoading ? (
          <div className="grid h-24 place-items-center">
            <Spinner />
          </div>
        ) : mails.length === 0 ? (
          <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">
            {loaded.error ?? "Ova kampanja još nema napisan mejl."}
          </p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
            {mails.map((mail) => (
              <li key={mail.title}>
                <button
                  type="button"
                  className="block w-full cursor-pointer p-3 text-left text-sm hover:bg-muted"
                  onClick={() =>
                    onPick({
                      name: `${campaign?.name ?? ""} — ${mail.title.replace("K", "k")}`.slice(
                        0,
                        100,
                      ),
                      subject: mail.subject,
                      body: mail.body,
                    })
                  }
                >
                  <span className="text-xs text-muted-foreground">
                    {mail.title}
                  </span>
                  <span className="block truncate font-medium">
                    {mail.subject || "(bez naslova)"}
                  </span>
                  <span className="line-clamp-2 text-muted-foreground">
                    {htmlToText(mail.body)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
