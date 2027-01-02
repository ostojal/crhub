"use client";

import {
  PlacementDialog,
  TemplateMenu,
  type Placement,
  type TemplateName,
} from "@/components/campaigns/sequence-templates";
import { DiscardDialog } from "@/components/discard-dialog";
import {
  TemplateDialog,
  type TemplateDraft,
} from "@/components/email/template-dialog";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  getTemplateForCampaign,
  saveCampaignSequence,
  sendCampaignTestEmail,
} from "@/lib/actions/campaigns";
import {
  MAX_DELAY_DAYS,
  MAX_STEPS,
  MAX_VARIANTS,
} from "@/lib/campaigns/constants";
import {
  BUILTIN_PLACEHOLDERS,
  renderCampaignText,
  spintaxSeed,
} from "@/lib/campaigns/render";
import { htmlToText, isEmptyHtml } from "@/lib/email/html";
import { sanitizeInBrowser } from "@/lib/email/sanitize-client";
import type { PlaceholderContact } from "@/lib/email/placeholders";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { replySubject } from "@/lib/email/reply";
import {
  ClockIcon,
  EyeIcon,
  PlusIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

type VariantState = { uid: number; subject: string; body: string };
type StepState = {
  uid: number;
  delayDays: number;
  sameThread: boolean;
  variants: VariantState[];
};

type Sample = {
  email: string;
  contact: PlaceholderContact;
  custom: Record<string, string>;
  seedId: number;
};

// Jedinstveni ključevi za korake i varijante (za React key i editor)
let uidCounter = 0;
const nextUid = () => (uidCounter += 1);

const LETTERS = "ABCDE";

const DEMO_SAMPLE: Sample = {
  email: "petar@primer.rs",
  contact: {
    first_name: "Petar",
    last_name: "Petrović",
    company: "Primer d.o.o.",
    job_title: "Direktor marketinga",
    city: "Beograd",
  },
  custom: {},
  seedId: 1,
};

const stepDomId = (uid: number) => `korak-${uid}`;

export function SequenceEditor({
  campaignId,
  campaignName,
  initialSteps,
  customKeys,
  sample,
  accounts,
  textOnly,
  templates,
  incoming,
  canEditTemplates,
}: {
  campaignId: number;
  campaignName: string;
  initialSteps: {
    delayDays: number;
    sameThread: boolean;
    variants: { subject: string; body: string }[];
  }[];
  customKeys: string[];
  sample: Sample | null;
  accounts: {
    id: number;
    email: string;
    from_name: string | null;
    signature: string | null;
  }[];
  // Kampanja šalje čist tekst, pa i pregled mora da ga pokaže
  textOnly: boolean;
  templates: TemplateName[];
  // Šablon sa kojim se stiglo sa strane Mejl šabloni
  incoming: { name: string; subject: string; body: string } | null;
  canEditTemplates: boolean;
}) {
  const router = useRouter();
  // U niz u kome još ništa ne piše šablon ide pravo u prvi korak
  const startsBlank =
    initialSteps.length === 1 &&
    initialSteps[0].variants.every((v) => !v.subject && isEmptyHtml(v.body));
  const [placing, setPlacing] = useState(startsBlank ? null : incoming);
  const [replacing, setReplacing] = useState<{
    stepUid: number;
    variantUid: number;
    templateId: number;
  } | null>(null);
  const [loadingStep, setLoadingStep] = useState<number | null>(null);
  const [savingAs, setSavingAs] = useState<TemplateDraft | null>(null);
  const [activeVariant, setActiveVariant] = useState<Record<number, number>>(
    {},
  );
  const [preview, setPreview] = useState<{
    step: number;
    variant: number;
  } | null>(null);
  const [testFor, setTestFor] = useState<{
    step: number;
    variant: number;
  } | null>(null);
  const [isPending, startTransition] = useTransition();
  // Redni broj izmene: ako se kuca i dok čuvanje traje, izmene posle klika
  // na "Sačuvaj" ostaju nesačuvane
  const revision = useRef(0);
  const [dirty, setDirty] = useState(startsBlank && !!incoming);
  useUnsavedChanges(dirty);

  const [steps, setStepsState] = useState<StepState[]>(() =>
    initialSteps.map((step) => ({
      uid: nextUid(),
      delayDays: step.delayDays,
      sameThread: step.sameThread,
      variants: (startsBlank && incoming
        ? [{ subject: incoming.subject, body: incoming.body }]
        : step.variants
      ).map((v) => ({ uid: nextUid(), ...v })),
    })),
  );
  const setSteps = (change: (current: StepState[]) => StepState[]) => {
    revision.current += 1;
    setDirty(true);
    setStepsState(change);
  };

  const update = (stepUid: number, patch: Partial<StepState>) =>
    setSteps((current) =>
      current.map((s) => (s.uid === stepUid ? { ...s, ...patch } : s)),
    );

  const updateVariant = (
    stepUid: number,
    variantUid: number,
    patch: Partial<VariantState>,
  ) =>
    setSteps((current) =>
      current.map((s) =>
        s.uid === stepUid
          ? {
              ...s,
              variants: s.variants.map((v) =>
                v.uid === variantUid ? { ...v, ...patch } : v,
              ),
            }
          : s,
      ),
    );

  const addStep = () =>
    setSteps((current) => [
      ...current,
      {
        uid: nextUid(),
        delayDays: 3,
        sameThread: true,
        variants: [{ uid: nextUid(), subject: "", body: "" }],
      },
    ]);

  const removeStep = (stepUid: number) =>
    setSteps((current) => current.filter((s) => s.uid !== stepUid));

  const addVariant = (step: StepState) => {
    // Nova varijanta kreće kao kopija prve — lakše je menjati nego pisati
    // ispočetka
    const base = step.variants[0];
    update(step.uid, {
      variants: [
        ...step.variants,
        {
          uid: nextUid(),
          subject: base?.subject ?? "",
          body: base?.body ?? "",
        },
      ],
    });
    setActiveVariant((a) => ({ ...a, [step.uid]: step.variants.length }));
  };

  const removeVariant = (step: StepState, index: number) => {
    update(step.uid, { variants: step.variants.filter((_, i) => i !== index) });
    setActiveVariant((a) => ({ ...a, [step.uid]: 0 }));
  };

  // Šablon iz adrese je iskorišćen; osvežavanje ne sme da ga ponudi opet
  const forgetIncoming = () => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("sablon")) return;
    url.searchParams.delete("sablon");
    window.history.replaceState(null, "", url);
  };

  const placeTemplate = (placement: Placement) => {
    if (!placing) return;
    const variant = {
      uid: nextUid(),
      subject: placing.subject,
      body: placing.body,
    };
    setPlacing(null);

    let target: number;
    if (placement.kind === "new") {
      target = nextUid();
      setSteps((current) => [
        ...current,
        { uid: target, delayDays: 3, sameThread: true, variants: [variant] },
      ]);
    } else {
      const step = steps[placement.step];
      target = step.uid;
      const kept = placement.kind === "variant" ? step.variants : [];
      update(step.uid, { variants: [...kept, variant] });
      setActiveVariant((a) => ({ ...a, [step.uid]: kept.length }));
    }
    // Ubačeni tekst je možda na dnu dugačke strane
    requestAnimationFrame(() =>
      document
        .getElementById(stepDomId(target))
        ?.scrollIntoView({ block: "start" }),
    );
  };

  const insertTemplate = async ({
    stepUid,
    variantUid,
    templateId,
  }: NonNullable<typeof replacing>) => {
    setReplacing(null);
    setLoadingStep(stepUid);
    const result = await getTemplateForCampaign(templateId).catch(() => ({
      ok: false as const,
      error: "Greška pri učitavanju šablona.",
    }));
    setLoadingStep(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    // Nov ključ, jer editor tekst čita samo kad se napravi
    updateVariant(stepUid, variantUid, {
      uid: nextUid(),
      subject: result.template.subject,
      body: result.template.body,
    });
  };

  const handleSave = () => {
    const saving = revision.current;
    startTransition(async () => {
      const result = await saveCampaignSequence(
        campaignId,
        steps.map((step) => ({
          delayDays: step.delayDays,
          sameThread: step.sameThread,
          variants: step.variants.map((v) => ({
            subject: v.subject,
            body: v.body,
          })),
        })),
      );
      if (result.ok) {
        toast.success(result.message);
        if (revision.current === saving) setDirty(false);
        forgetIncoming();
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  };

  const fieldOptions = useMemo(
    () => placeholderOptions(BUILTIN_PLACEHOLDERS, customKeys),
    [customKeys],
  );

  const totalDays = steps
    .slice(1)
    .reduce((sum, s) => sum + (s.delayDays || 0), 0);

  return (
    <div className="space-y-4">
      <Card size="sm">
        <CardContent className="space-y-1 pt-4 text-sm text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">
              Personalizacija:
            </span>{" "}
            otkucaj <kbd className="rounded border px-1 font-mono">{"{{"}</kbd>{" "}
            u naslovu ili tekstu i izaberi polje, ili klikni „Ubaci polje”. Za
            obraćanje po padežu: <code>{"{{oslovljavanje}}"}</code> → „Poštovani
            Predraže” / „Poštovana Ljubice”.
          </p>
          <p>
            Rezervna vrednost kad je polje prazno:{" "}
            <code>{"{{ime_vokativ | kolega}}"}</code> · Spintax (nasumična
            varijacija): <code>{"{Zdravo|Pozdrav|Dobar dan}"}</code>
          </p>
          <p>
            Follow up se šalje samo leadovima koji nisu odgovorili. Potpis
            naloga se dodaje automatski.
          </p>
        </CardContent>
      </Card>

      {steps.map((step, index) => {
        const variantIndex = Math.min(
          activeVariant[step.uid] ?? 0,
          step.variants.length - 1,
        );
        const variant = step.variants[variantIndex];
        const isFirst = index === 0;

        return (
          <div
            key={step.uid}
            id={stepDomId(step.uid)}
            className="scroll-mt-20 space-y-2"
          >
            {!isFirst && (
              <div className="flex flex-wrap items-center gap-2 ps-2 text-sm text-muted-foreground">
                <ClockIcon className="size-4" />
                Čekaj
                <Input
                  type="number"
                  min={0}
                  max={MAX_DELAY_DAYS}
                  value={step.delayDays}
                  onChange={(e) =>
                    update(step.uid, { delayDays: Number(e.target.value) })
                  }
                  className="h-7 w-16"
                  aria-label={`Broj dana pre koraka ${index + 1}`}
                />
                dana posle prethodnog mejla, ako nema odgovora
              </div>
            )}

            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle>
                  {isFirst
                    ? "Korak 1 — prvi mejl"
                    : `Korak ${index + 1} — follow up`}
                </CardTitle>
                <div className="flex flex-wrap items-center gap-1">
                  <TemplateMenu
                    templates={templates}
                    canEdit={canEditTemplates}
                    canSave={!isEmptyHtml(variant.body)}
                    isLoading={loadingStep === step.uid}
                    onPick={(templateId) => {
                      const choice = {
                        stepUid: step.uid,
                        variantUid: variant.uid,
                        templateId,
                      };
                      if (isEmptyHtml(variant.body)) insertTemplate(choice);
                      else setReplacing(choice);
                    }}
                    onSave={() =>
                      setSavingAs({
                        name: `${campaignName} — korak ${index + 1}`.slice(
                          0,
                          100,
                        ),
                        // Odgovor u istoj niti nema svoj naslov
                        subject:
                          variant.subject || steps[0].variants[0].subject,
                        body: variant.body,
                      })
                    }
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setPreview({ step: index, variant: variantIndex })
                    }
                  >
                    <EyeIcon data-icon="inline-start" />
                    Pregled
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setTestFor({ step: index, variant: variantIndex })
                    }
                  >
                    <SendIcon data-icon="inline-start" />
                    Probni mejl
                  </Button>
                  {!isFirst && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Ukloni korak ${index + 1}`}
                      onClick={() => removeStep(step.uid)}
                    >
                      <Trash2Icon className="size-4" />
                    </Button>
                  )}
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center gap-1">
                  {step.variants.map((v, i) => (
                    <Button
                      key={v.uid}
                      size="xs"
                      variant={i === variantIndex ? "default" : "outline"}
                      onClick={() =>
                        setActiveVariant((a) => ({ ...a, [step.uid]: i }))
                      }
                    >
                      Varijanta {LETTERS[i]}
                    </Button>
                  ))}
                  {step.variants.length < MAX_VARIANTS && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => addVariant(step)}
                    >
                      <PlusIcon data-icon="inline-start" />
                      A/B varijanta
                    </Button>
                  )}
                  {step.variants.length > 1 && (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => removeVariant(step, variantIndex)}
                    >
                      Ukloni varijantu {LETTERS[variantIndex]}
                    </Button>
                  )}
                </div>
                {step.variants.length > 1 && (
                  <p className="text-xs text-muted-foreground">
                    Leadovi se ravnomerno dele na varijante; rezultati po
                    varijanti su na kartici Pregled.
                  </p>
                )}

                {!isFirst && (
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={step.sameThread}
                      onCheckedChange={(checked) =>
                        update(step.uid, { sameThread: checked === true })
                      }
                    />
                    Pošalji kao odgovor u istoj niti („Re: …”)
                  </label>
                )}

                {(isFirst || !step.sameThread) && (
                  <div className="space-y-2">
                    <Label htmlFor={`subject-${variant.uid}`}>Naslov</Label>
                    <PlaceholderInput
                      id={`subject-${variant.uid}`}
                      value={variant.subject}
                      onChange={(subject) =>
                        updateVariant(step.uid, variant.uid, { subject })
                      }
                      options={fieldOptions}
                      placeholder="{Saradnja|Predlog saradnje} sa {{firma}}"
                    />
                  </div>
                )}

                <div className="space-y-2">
                  <Label>Tekst</Label>
                  <RichTextEditor
                    key={variant.uid}
                    defaultValue={variant.body}
                    onChange={(html) => {
                      if (html === variant.body) return;
                      updateVariant(step.uid, variant.uid, { body: html });
                    }}
                    ariaLabel={`Tekst koraka ${index + 1}`}
                    placeholders={fieldOptions}
                    placeholder={
                      isFirst
                        ? "{{oslovljavanje}}, …"
                        : "{{oslovljavanje}}, samo da proverim da li ste videli moju prethodnu poruku…"
                    }
                    minHeight="12rem"
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="outline"
          onClick={addStep}
          disabled={steps.length >= MAX_STEPS}
        >
          <PlusIcon data-icon="inline-start" />
          Dodaj follow up
        </Button>
        <p className="text-sm text-muted-foreground">
          {steps.length} {steps.length === 1 ? "korak" : "koraka"} · ceo niz
          traje oko {totalDays} {totalDays === 1 ? "dan" : "dana"}
        </p>
      </div>

      <div className="sticky bottom-(--bottom-nav) z-10 -mx-4 flex items-center gap-3 border-t bg-background/90 px-4 py-3 backdrop-blur">
        <Button onClick={handleSave} disabled={isPending}>
          {isPending && <Spinner data-icon="inline-start" />}
          {isPending ? "Čuvanje…" : "Sačuvaj niz"}
        </Button>
        {dirty && (
          <span className="text-sm text-muted-foreground">
            Ima nesačuvanih izmena.
          </span>
        )}
      </div>

      <DiscardDialog
        open={!!replacing}
        title="Zameniti tekst koraka?"
        description="Šablon menja naslov i tekst koji su sada u ovom koraku."
        action="Zameni"
        onCancel={() => setReplacing(null)}
        onConfirm={() => replacing && insertTemplate(replacing)}
      />

      {placing && (
        <PlacementDialog
          name={placing.name}
          steps={steps.map((step, index) => ({
            title:
              index > 0 && step.sameThread
                ? "odgovor u istoj niti"
                : step.variants[0].subject,
            variants: step.variants.length,
          }))}
          onPick={placeTemplate}
          onClose={() => {
            setPlacing(null);
            forgetIncoming();
          }}
        />
      )}

      {savingAs && (
        <TemplateDialog
          template={savingAs}
          existing={templates}
          onClose={() => setSavingAs(null)}
          onSaved={() => router.refresh()}
        />
      )}

      {preview && steps[preview.step] && (
        <PreviewDialog
          steps={steps}
          stepIndex={preview.step}
          variantIndex={preview.variant}
          sample={sample ?? DEMO_SAMPLE}
          isDemo={!sample}
          account={accounts[0] ?? null}
          textOnly={textOnly}
          onClose={() => setPreview(null)}
        />
      )}

      {testFor && (
        <TestDialog
          campaignId={campaignId}
          position={testFor.step + 1}
          variant={testFor.variant}
          accounts={accounts}
          onClose={() => setTestFor(null)}
        />
      )}
    </div>
  );
}

function PreviewDialog({
  steps,
  stepIndex,
  variantIndex,
  sample,
  isDemo,
  account,
  textOnly,
  onClose,
}: {
  steps: StepState[];
  stepIndex: number;
  variantIndex: number;
  sample: Sample;
  isDemo: boolean;
  account: {
    email: string;
    from_name: string | null;
    signature: string | null;
  } | null;
  textOnly: boolean;
  onClose: () => void;
}) {
  const step = steps[stepIndex];
  const variant =
    step.variants[Math.min(variantIndex, step.variants.length - 1)];
  const sender = account
    ? { full_name: account.from_name, email: account.email }
    : { full_name: "Tvoje Ime", email: "ti@firma.rs" };

  const render = (text: string, html: boolean) =>
    renderCampaignText(text, {
      contact: sample.contact,
      sender,
      custom: sample.custom,
      seed: spintaxSeed(sample.seedId, stepIndex + 1),
      html,
    });

  const firstSubject = steps[0]?.variants[0]?.subject ?? "";
  const subject =
    stepIndex > 0 && step.sameThread
      ? replySubject(render(firstSubject, false))
      : render(variant.subject, false);

  let body = isEmptyHtml(variant.body) ? "" : render(variant.body, true);
  if (account?.signature) body = `${body}<br><br>${account.signature}`;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Pregled — korak {stepIndex + 1}</DialogTitle>
          <DialogDescription>
            {isDemo
              ? "Primer sa izmišljenim kontaktom (kampanja još nema leadove)."
              : `Kako mejl izgleda za ${sample.email}.`}{" "}
            Spintax se bira nasumično za svakog leada.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 rounded-md border p-4">
          <p className="text-sm">
            <span className="text-muted-foreground">Naslov: </span>
            <span className="font-medium">{subject || "(bez naslova)"}</span>
          </p>
          {textOnly ? (
            <p className="text-sm break-words whitespace-pre-wrap">
              {htmlToText(body)}
            </p>
          ) : (
            <div
              className="text-sm [&_a]:text-primary [&_a]:underline [&_img]:max-w-full [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"
              dangerouslySetInnerHTML={{ __html: sanitizeInBrowser(body) }}
            />
          )}
        </div>
        {textOnly && (
          <p className="text-sm text-muted-foreground">
            Kampanja šalje čist tekst, pa primalac ne vidi slike, boje ni
            formatiranje — ni u potpisu. To se isključuje u podešavanjima
            kampanje („Šalji kao čist tekst”).
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TestDialog({
  campaignId,
  position,
  variant,
  accounts,
  onClose,
}: {
  campaignId: number;
  position: number;
  variant: number;
  accounts: { id: number; email: string }[];
  onClose: () => void;
}) {
  const [to, setTo] = useState("");
  const [accountId, setAccountId] = useState(
    accounts[0] ? String(accounts[0].id) : "",
  );
  const [isPending, startTransition] = useTransition();

  const handleSend = () => {
    startTransition(async () => {
      const result = await sendCampaignTestEmail(campaignId, {
        position,
        variant,
        to,
        accountId: Number(accountId),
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
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Probni mejl — korak {position}</DialogTitle>
          <DialogDescription>
            Šalje se sačuvana verzija koraka, sa podacima prvog leada. Sačuvaj
            niz pre slanja ako si nešto menjao.
          </DialogDescription>
        </DialogHeader>
        {accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Prvo poveži nalog na kartici Email nalozi.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Šalje se sa naloga</Label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>
                      {a.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="test-to">Primalac</Label>
              <Input
                id="test-to"
                type="email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="tvoja adresa (prazno = tvoj nalog u aplikaciji)"
              />
            </div>
          </div>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Otkaži</Button>
          </DialogClose>
          <Button
            onClick={handleSend}
            disabled={isPending || accounts.length === 0}
          >
            {isPending && <Spinner data-icon="inline-start" />}
            {isPending ? "Slanje…" : "Pošalji probu"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
