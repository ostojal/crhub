"use client";

import { useProgress } from "@/lib/progress";
import { DiscardDialog } from "@/components/discard-dialog";
import { BlockedNotice } from "@/components/email/blocked-notice";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PlaceholderInput,
  placeholderOptions,
} from "@/components/ui/placeholder-autocomplete";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  composeEmail,
  getComposeContext,
  updateScheduledEmail,
  type ComposeContext,
} from "@/lib/actions/emails";
import { MAX_TOTAL_ATTACHMENT_BYTES, SEND_WEEKDAYS } from "@/lib/constants";
import { isEmptyHtml, looksLikeHtml, textToHtml } from "@/lib/email/html";
import {
  applyPlaceholders,
  emptyPlaceholders,
  PLACEHOLDER_INFO,
  PLACEHOLDER_TOKENS,
  type PlaceholderContact,
  type PlaceholderSender,
} from "@/lib/email/placeholders";
import type { BlockedAddress } from "@/lib/campaigns/blocklist";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatBytes } from "@/lib/format";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { MailIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

// Polja koja kompozer zamenjuje pri slanju
const COMPOSE_FIELDS = placeholderOptions(PLACEHOLDER_TOKENS);

const NO_TEMPLATE = "none";

// datetime-local radi sa lokalnim vremenom bez zone; pretvaramo ga u ISO tek
// pri slanju, pa server uvek dobija UTC
function toLocalInputValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

// Prošli termin zakazivanja, ako još nije prošao. Inače isto vreme na prvi
// radni dan kada je to vreme još pred nama (i danas, ako nije prošlo).
// Računa se u pretraživaču, pa je to lokalno vreme pošiljaoca.
function suggestedSchedule(lastAt: string, now: Date): Date {
  const last = new Date(lastAt);
  if (last > now) return last;

  const slot = new Date(now);
  slot.setHours(last.getHours(), last.getMinutes(), 0, 0);

  const isoWeekday = (date: Date) => date.getDay() || 7;
  while (slot <= now || !SEND_WEEKDAYS.has(isoWeekday(slot))) {
    slot.setDate(slot.getDate() + 1);
  }

  return slot;
}

function toggle(list: number[], id: number): number[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

// Potpis ide na dno poruke, odvojen praznim redom (kao u Gmailu)
function signatureBlock(
  signature: string | null,
  contact: PlaceholderContact,
  sender: PlaceholderSender,
): string {
  if (!signature) return "";

  const filled = applyPlaceholders(signature, contact, sender);
  return `<br><br>${looksLikeHtml(filled) ? filled : textToHtml(filled)}`;
}

// Zakazani mejl koji se menja umesto da se pravi novi
export type EmailDraft = {
  id: number;
  toEmail: string;
  subject: string;
  body: string;
  ccIds: number[];
  bccIds: number[];
  attachmentIds: number[];
  scheduledAt: string;
  // Follow up u niti originala — naslov se ne sme menjati
  isReply?: boolean;
};

// Renderuje se uslovno (kad je otvoren) da stanje uvek krene sveže
export function ComposeEmailDialog({
  contactId,
  contactName,
  draft,
  onClose,
}: {
  contactId: number;
  contactName: string;
  draft?: EmailDraft | null;
  onClose: () => void;
}) {
  const isEdit = !!draft;
  const router = useRouter();

  const [context, setContext] = useState<ComposeContext | null>(null);
  const [templateId, setTemplateId] = useState(NO_TEMPLATE);
  // Adresa kontakta je samo predlog — pošiljalac je može izmeniti (npr. lična
  // umesto opšte adrese firme). Ne menja podatke o kontaktu.
  const [to, setTo] = useState(draft?.toEmail ?? "");
  const [subject, setSubject] = useState(draft?.subject ?? "");
  const [body, setBody] = useState(draft?.body ?? "");
  // Menja se kad potpis stigne sa servera, da se editor remountuje sa njim
  const [signatureLoaded, setSignatureLoaded] = useState(false);
  const [cc, setCc] = useState<number[]>(draft?.ccIds ?? []);
  const [bcc, setBcc] = useState<number[]>(draft?.bccIds ?? []);
  const [attachmentIds, setAttachmentIds] = useState<number[]>(
    draft?.attachmentIds ?? [],
  );
  // Ima smisla samo kad kontakt već ima poslat mejl (context.replyTo)
  const [asReply, setAsReply] = useState(true);
  const [mode, setMode] = useState<"now" | "later">(isEdit ? "later" : "now");
  const [scheduledAt, setScheduledAt] = useState(
    draft ? toLocalInputValue(new Date(draft.scheduledAt)) : "",
  );
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);
  // Korisnik je nešto napisao ili izabrao od otvaranja (ili od izbora šablona)
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState<
    { kind: "close" } | { kind: "template"; value: string } | null
  >(null);
  // Polja koja su u šablonu, a ovom kontaktu su prazna
  const [templateGaps, setTemplateGaps] = useState<string[]>([]);
  // Razlog blokade po adresi: stiže uz kontakt, a za ručno upisanu adresu tek
  // kad server odbije slanje
  const [blocked, setBlocked] = useState<Record<string, BlockedAddress>>({});
  const [confirmedTo, setConfirmedTo] = useState<string | null>(null);

  useUnsavedChanges(dirty);

  const edited =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setDirty(true);
    };

  const requestClose = () => {
    if (dirty && !isPending) setConfirming({ kind: "close" });
    else onClose();
  };

  // Šabloni, CC/BCC liste, potpis i stanje Gmail veze stižu jednim pozivom
  // kad se dijalog otvori
  useEffect(() => {
    let cancelled = false;

    getComposeContext(contactId).then((result) => {
      if (cancelled) return;

      setContext(result);
      if (result.ok && result.blocked && result.contact.email) {
        setBlocked({
          [result.contact.email.trim().toLowerCase()]: result.blocked,
        });
      }

      if (!isEdit && result.ok) {
        setTo(result.contact.email ?? "");

        // Potpis se odmah upisuje u telo (kao u Gmailu) da korisnik vidi i
        // može da ga izmeni pre slanja. Pri izmeni je već u tekstu.
        if (result.signature) {
          setBody(
            signatureBlock(result.signature, result.contact, result.sender),
          );
          setSignatureLoaded(true);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [contactId, isEdit]);

  const applyTemplate = (value: string) => {
    setTemplateId(value);
    setTemplateGaps([]);
    if (value === NO_TEMPLATE || !context?.ok) return;

    const template = context.templates.find((t) => String(t.id) === value);
    if (!template) return;

    const { contact, sender, signature } = context;
    setTemplateGaps(
      emptyPlaceholders(`${template.subject}\n${template.body}`, contact),
    );
    setDirty(false);

    // Placeholderi se zamenjuju odmah, a polja ostaju izmenjiva
    setSubject(applyPlaceholders(template.subject, contact, sender));

    const templateBody = applyPlaceholders(template.body, contact, sender);
    setBody(
      `${looksLikeHtml(templateBody) ? templateBody : textToHtml(templateBody)}${signatureBlock(signature, contact, sender)}`,
    );
  };

  const handleTemplate = (value: string) => {
    // Šablon zamenjuje ceo tekst; ono što je već napisano ne sme da nestane
    // bez pitanja
    if (dirty && value !== NO_TEMPLATE && !isEmptyHtml(body)) {
      setConfirming({ kind: "template", value });
    } else {
      applyTemplate(value);
    }
  };

  const selectedBytes = context?.ok
    ? context.attachments
        .filter((a) => attachmentIds.includes(a.id))
        .reduce((sum, a) => sum + a.size_bytes, 0)
    : 0;

  const tooBig = selectedBytes > MAX_TOTAL_ATTACHMENT_BYTES;

  const suggestion =
    context?.ok && context.lastScheduledAt
      ? {
          at: suggestedSchedule(context.lastScheduledAt, new Date()),
          sameAsLast: new Date(context.lastScheduledAt) > new Date(),
        }
      : null;

  const replyTo = !isEdit && asReply && context?.ok ? context.replyTo : null;
  // Odgovor nosi naslov originala (server ga svejedno nameće), a šablon tada
  // menja samo telo
  const effectiveSubject = replyTo ? replyTo.subject : subject;
  const subjectLocked = !!replyTo || !!draft?.isReply;

  const address = to.trim().toLowerCase();
  const block = blocked[address] ?? null;
  const gaps = context?.ok
    ? [
        ...new Set([
          ...templateGaps,
          ...emptyPlaceholders(`${effectiveSubject}\n${body}`, context.contact),
        ]),
      ].map((token) => PLACEHOLDER_INFO[token]?.label ?? token)
    : [];

  const handleSubmit = () => {
    if (mode === "later" && !scheduledAt) {
      toast.error("Izaberi vreme slanja.");
      return;
    }

    const payload = {
      to,
      cc,
      bcc,
      subject: effectiveSubject,
      body,
      attachmentIds,
      templateId: templateId === NO_TEMPLATE ? null : Number(templateId),
      allowBlocked: block !== null && confirmedTo === address,
      // Pri izmeni „odmah" znači: pomeri termin na sad, pa ga cron pošalje u
      // sledećem prolazu (mejl ostaje u redu, ne šalje se iz ove akcije)
      scheduledAt:
        mode === "later"
          ? new Date(scheduledAt).toISOString()
          : isEdit
            ? new Date().toISOString()
            : undefined,
    };

    startTransition(async () => {
      const result = draft
        ? await updateScheduledEmail(draft.id, payload)
        : await composeEmail({
            contactId,
            ...payload,
            replyToEmailId: replyTo?.id ?? null,
          });

      if (result.ok) {
        toast.success(result.message);
        onClose();
        router.refresh();
      } else {
        if ("blocked" in result) {
          setBlocked((current) => ({ ...current, [address]: result.blocked }));
        }
        toast.error(result.error);
        // Neuspelo slanje je promenilo status kontakta
        router.refresh();
      }
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && requestClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Izmeni zakazani mejl" : "Kontaktiraj"}
          </DialogTitle>
          <DialogDescription>
            Kontakt: <span className="font-medium">{contactName}</span>
          </DialogDescription>
        </DialogHeader>

        {!context && (
          <p className="py-6 text-sm text-muted-foreground">Učitavanje…</p>
        )}

        {context && !context.ok && (
          <p className="py-6 text-sm text-destructive">{context.error}</p>
        )}

        {context?.ok && context.gmail !== "connected" && (
          <div className="space-y-3 py-4">
            <p className="text-sm">
              {context.gmail === "broken"
                ? "Veza sa Gmail nalogom je istekla ili je opozvana. Poveži nalog ponovo da bi mogao da šalješ mejlove."
                : "Da bi slao mejlove iz aplikacije, prvo poveži svoj Gmail nalog. Mejlovi se šalju sa tvoje adrese, a odgovori stižu u tvoje sanduče."}
            </p>
            <Button asChild>
              <Link href="/api/google/connect" prefetch={false}>
                <MailIcon data-icon="inline-start" />
                Poveži Gmail
              </Link>
            </Button>
          </div>
        )}

        {context?.ok && context.gmail === "connected" && (
          <>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email-to">Prima</Label>
                <Input
                  id="email-to"
                  type="email"
                  value={to}
                  onChange={(e) => edited(setTo)(e.target.value)}
                  autoComplete="off"
                  placeholder="ime@firma.rs"
                />
                {block && (
                  <BlockedNotice
                    reason={block.reason}
                    since={block.since}
                    confirmed={confirmedTo === address}
                    onConfirm={(value) =>
                      setConfirmedTo(value ? address : null)
                    }
                  />
                )}
                {!context.contact.email && (
                  <p className="text-xs text-muted-foreground">
                    Kontakt nema sačuvanu email adresu — upiši je ovde. Mejl se
                    evidentira uz kontakt, ali se adresa ne upisuje u njegov
                    karton.
                  </p>
                )}
              </div>

              {context.templates.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="email-template">Šablon</Label>
                  <Select value={templateId} onValueChange={handleTemplate}>
                    <SelectTrigger id="email-template" className="w-full">
                      <SelectValue placeholder="Bez šablona" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_TEMPLATE}>Bez šablona</SelectItem>
                      {context.templates.map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {context.ccOptions.length > 0 && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <RecipientPicker
                    title="CC"
                    options={context.ccOptions}
                    selected={cc}
                    onToggle={(id) => edited(setCc)(toggle(cc, id))}
                  />
                  <RecipientPicker
                    title="BCC"
                    options={context.ccOptions}
                    selected={bcc}
                    onToggle={(id) => edited(setBcc)(toggle(bcc, id))}
                  />
                </div>
              )}

              {!isEdit && context.replyTo && (
                <div className="space-y-1">
                  <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-10">
                    <Checkbox
                      checked={asReply}
                      onCheckedChange={(checked) =>
                        setAsReply(checked === true)
                      }
                    />
                    <span>
                      Pošalji kao odgovor na prethodni mejl (
                      {formatDate(context.replyTo.sentAt)})
                    </span>
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Mejl ide u istu nit kao „{context.replyTo.subject}”, umesto
                    kao zaseban mejl.
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="email-subject">Naslov</Label>
                <PlaceholderInput
                  id="email-subject"
                  value={effectiveSubject}
                  onChange={edited(setSubject)}
                  options={COMPOSE_FIELDS}
                  disabled={subjectLocked}
                  placeholder="Naslov mejla"
                />
                {subjectLocked && (
                  <p className="text-xs text-muted-foreground">
                    Odgovor zadržava naslov prethodnog mejla, da bi ostao u
                    istoj niti.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label>Poruka</Label>
                {/* key remountuje editor kad šablon zameni sadržaj */}
                <RichTextEditor
                  key={`${templateId}-${signatureLoaded}`}
                  defaultValue={body}
                  onChange={(value) => {
                    setBody(value);
                    if (value !== body) setDirty(true);
                  }}
                  ariaLabel="Tekst mejla"
                  placeholder="Tekst mejla… (otkucaj {{ za polja kao što je {{oslovljavanje}})"
                  placeholders={COMPOSE_FIELDS}
                />
                {gaps.length > 0 && (
                  <p
                    role="status"
                    className="rounded-lg border border-amber-600/40 bg-amber-500/10 p-3 text-sm"
                  >
                    Kontakt nema upisano: {gaps.join(", ")}. Na tim mestima u
                    mejlu ne piše ništa, pa pročitaj tekst pre slanja.
                  </p>
                )}
              </div>

              {context.attachments.length > 0 && (
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Prilozi</legend>
                  {context.attachments.map((a) => (
                    <label
                      key={a.id}
                      className="flex items-center gap-2 text-sm pointer-coarse:min-h-10"
                    >
                      <Checkbox
                        checked={attachmentIds.includes(a.id)}
                        onCheckedChange={() =>
                          edited(setAttachmentIds)(toggle(attachmentIds, a.id))
                        }
                      />
                      <span className="min-w-0 break-words">{a.name}</span>
                      <span className="shrink-0 text-muted-foreground">
                        ({formatBytes(a.size_bytes)})
                      </span>
                    </label>
                  ))}
                  {tooBig && (
                    <p className="text-sm text-destructive">
                      Prilozi su preveliki ({formatBytes(selectedBytes)}, a
                      najviše je {formatBytes(MAX_TOTAL_ATTACHMENT_BYTES)}).
                    </p>
                  )}
                </fieldset>
              )}

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Slanje</legend>
                <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-10">
                  <input
                    type="radio"
                    name="email-mode"
                    checked={mode === "now"}
                    onChange={() => setMode("now")}
                    className="size-4 shrink-0 accent-primary"
                  />
                  {isEdit ? "Pošalji što pre" : "Pošalji odmah"}
                </label>
                <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-10">
                  <input
                    type="radio"
                    name="email-mode"
                    checked={mode === "later"}
                    onChange={() => setMode("later")}
                    className="size-4 shrink-0 accent-primary"
                  />
                  {isEdit ? "Zakaži za drugo vreme" : "Zakaži za kasnije"}
                </label>

                {mode === "later" && (
                  <>
                    <Input
                      type="datetime-local"
                      value={scheduledAt}
                      min={toLocalInputValue(new Date())}
                      onChange={(e) => edited(setScheduledAt)(e.target.value)}
                      className="mt-1"
                    />
                    {suggestion && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setScheduledAt(toLocalInputValue(suggestion.at))
                        }
                      >
                        {suggestion.sameAsLast
                          ? "Kao prošli put"
                          : "Kao prošli put, sledeći radni dan"}
                        : {formatDateTime(suggestion.at)}
                      </Button>
                    )}
                  </>
                )}
              </fieldset>

              <p className="text-xs text-muted-foreground">
                Mejl se šalje kao{" "}
                {context.sender.full_name
                  ? `${context.sender.full_name} <${context.gmailEmail}>`
                  : context.gmailEmail}{" "}
                i automatski se evidentira kao kontaktiranje.
              </p>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={requestClose}>
                Otkaži
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={
                  isPending ||
                  tooBig ||
                  !address ||
                  (block !== null && confirmedTo !== address) ||
                  !effectiveSubject.trim() ||
                  isEmptyHtml(body)
                }
              >
                {isPending
                  ? isEdit
                    ? "Čuvanje…"
                    : "Slanje…"
                  : isEdit
                    ? "Sačuvaj izmene"
                    : mode === "later"
                      ? "Zakaži"
                      : "Pošalji"}
              </Button>
            </DialogFooter>
          </>
        )}

        <DiscardDialog
          open={confirming !== null}
          title={
            confirming?.kind === "template"
              ? "Zameniti napisani tekst?"
              : isEdit
                ? "Odbaciti izmene mejla?"
                : "Odbaciti mejl?"
          }
          description={
            confirming?.kind === "template"
              ? "Šablon zamenjuje naslov i ceo tekst poruke koji si napisao/la."
              : isEdit
                ? "Izmene nisu sačuvane. Mejl ostaje zakazan kakav je bio."
                : "Mejl nije poslat ni zakazan. Ako zatvoriš, tekst je izgubljen."
          }
          action={confirming?.kind === "template" ? "Zameni" : "Odbaci"}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const current = confirming;
            setConfirming(null);
            if (current?.kind === "template") applyTemplate(current.value);
            else onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function RecipientPicker({
  title,
  options,
  selected,
  onToggle,
}: {
  title: string;
  options: { id: number; email: string; label: string | null }[];
  selected: number[];
  onToggle: (id: number) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{title}</legend>
      {options.map((option) => (
        <label key={option.id} className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={selected.includes(option.id)}
            onCheckedChange={() => onToggle(option.id)}
          />
          <span className="min-w-0 truncate">
            {option.label ? `${option.label} — ` : ""}
            {option.email}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
