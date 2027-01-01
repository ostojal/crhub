"use client";

import { ContactLink } from "@/components/contact-link";
import { Spinner } from "@/components/ui/spinner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  findContactsByEmails,
  type ContactEmailEntry,
} from "@/lib/actions/contact-tools";
import {
  MAX_EMAILS_PER_LOOKUP,
  parseEmailLines,
} from "@/lib/contacts/email-tools";
import { Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { ProgressBar, deleteContactIds, type Progress } from "./tool-helpers";

type Lookup = { matches: ContactEmailEntry[]; notFound: string[] };

export function DeleteByEmailDialog({
  initialText = "",
  onClose,
}: {
  initialText?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [text, setText] = useState(initialText);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [isSearching, startSearch] = useTransition();

  const emails = useMemo(() => parseEmailLines(text), [text]);
  const busy = isSearching || !!progress;

  const search = () => {
    if (emails.length === 0) {
      toast.error("Unesi bar jednu adresu.");
      return;
    }
    if (emails.length > MAX_EMAILS_PER_LOOKUP) {
      toast.error(`Najviše ${MAX_EMAILS_PER_LOOKUP} redova odjednom.`);
      return;
    }
    startSearch(async () => {
      const result = await findContactsByEmails(emails);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setLookup({ matches: result.matches, notFound: result.notFound });
    });
  };

  const runDelete = async () => {
    if (!lookup) return;
    setConfirmOpen(false);
    const { deleted, error } = await deleteContactIds(
      lookup.matches.map((c) => c.id),
      setProgress,
    );
    setProgress(null);
    router.refresh();

    if (error) {
      toast.error(`${error} Obrisano pre greške: ${deleted}.`);
      return;
    }
    toast.success(`Prebačeno u korpu: ${deleted}.`);
    onClose();
  };

  const matchCount = lookup?.matches.length ?? 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !progress && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Brisanje kontakata po mejl adresi</DialogTitle>
          <DialogDescription>
            Jedan red = jedan kontakt. Briše se kontakt čije se polje za mejl
            poklapa sa redom u celosti (razmaci i velika slova nisu bitni). Red
            „ana@firma.rs, marko@firma.rs” briše samo kontakt koji ima baš te
            dve adrese u polju — ne i kontakte sa samo jednom od njih.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="delete-emails">Mejl adrese</Label>
            <Textarea
              id="delete-emails"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setLookup(null);
              }}
              disabled={busy}
              placeholder={"marko@firma.rs\nana@primer.com"}
              className="max-h-64 min-h-32 font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground tabular-nums">
              Unetih redova: {emails.length}
            </p>
          </div>

          {lookup && (
            <div className="space-y-3">
              <p className="text-sm">
                {matchCount > 0 ? (
                  <>
                    Pronađeno <strong>{matchCount}</strong>{" "}
                    {matchCount === 1 ? "kontakt" : "kontakata"}.
                  </>
                ) : (
                  "Nijedan kontakt nema neku od ovih adresa."
                )}
                {lookup.notFound.length > 0 &&
                  ` Redova bez kontakta: ${lookup.notFound.length}.`}
              </p>

              {matchCount > 0 && (
                <ul className="max-h-60 divide-y overflow-y-auto rounded-md border text-sm">
                  {lookup.matches.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-1.5"
                    >
                      <ContactLink
                        contactId={c.id}
                        target="_blank"
                        className="font-medium hover:underline"
                      >
                        {c.name || c.company || "Bez imena"}
                      </ContactLink>
                      <span className="truncate text-xs text-muted-foreground">
                        {c.email}
                        {c.name && c.company ? ` · ${c.company}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {lookup.notFound.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground">
                    Redovi koji nisu pronađeni ({lookup.notFound.length})
                  </summary>
                  <p className="mt-2 max-h-40 overflow-y-auto rounded-md border p-2 font-mono text-xs break-all whitespace-pre-line">
                    {lookup.notFound.join("\n")}
                  </p>
                </details>
              )}
            </div>
          )}

          {progress && <ProgressBar progress={progress} label="Brisanje" />}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={!!progress}>
            Zatvori
          </Button>
          {lookup && matchCount > 0 ? (
            <Button
              variant="destructive"
              onClick={() => setConfirmOpen(true)}
              disabled={busy}
            >
              <Trash2Icon data-icon="inline-start" />
              Obriši {matchCount}
            </Button>
          ) : (
            <Button onClick={search} disabled={busy || emails.length === 0}>
              {isSearching && <Spinner data-icon="inline-start" />}
              {isSearching ? "Tražim…" : "Pronađi kontakte"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Obrisati {matchCount} {matchCount === 1 ? "kontakt" : "kontakata"}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Kontakti idu u korpu na svim projektima, a njihovi zakazani
              mejlovi se otkazuju. Iz korpe možeš da ih vratiš.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Odustani</AlertDialogCancel>
            <AlertDialogAction onClick={runDelete}>Obriši</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
