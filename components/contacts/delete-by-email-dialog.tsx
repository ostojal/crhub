"use client";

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
  extractEmails,
} from "@/lib/contacts/email-tools";
import { Trash2Icon } from "lucide-react";
import Link from "next/link";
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

  const emails = useMemo(() => extractEmails(text), [text]);
  const busy = isSearching || !!progress;

  const search = () => {
    if (emails.length === 0) {
      toast.error("Nijedna mejl adresa nije prepoznata.");
      return;
    }
    if (emails.length > MAX_EMAILS_PER_LOOKUP) {
      toast.error(`Najviše ${MAX_EMAILS_PER_LOOKUP} adresa odjednom.`);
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
    toast.success(`Obrisano kontakata: ${deleted}.`);
    onClose();
  };

  const matchCount = lookup?.matches.length ?? 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !progress && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Brisanje kontakata po mejl adresi</DialogTitle>
          <DialogDescription>
            Nalepi adrese — svaku u novom redu ili odvojene zarezom. Može i ceo
            tekst (npr. izveštaj o neisporučenim mejlovima ili kolona iz CSV-a):
            adrese se same izdvoje. Briše se svaki kontakt čiji se mejl poklapa.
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
              Prepoznato adresa: {emails.length}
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
                  ` Adresa bez kontakta: ${lookup.notFound.length}.`}
              </p>

              {matchCount > 0 && (
                <ul className="max-h-60 divide-y overflow-y-auto rounded-md border text-sm">
                  {lookup.matches.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-1.5"
                    >
                      <Link
                        href={`/contacts/${c.id}`}
                        target="_blank"
                        className="font-medium hover:underline"
                      >
                        {c.name || c.company || "Bez imena"}
                      </Link>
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
                    Adrese koje nisu pronađene ({lookup.notFound.length})
                  </summary>
                  <p className="mt-2 max-h-40 overflow-y-auto rounded-md border p-2 font-mono text-xs break-all">
                    {lookup.notFound.join(", ")}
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
              Ova akcija je nepovratna. Kontakti se trajno brišu sa svih
              projekata, zajedno sa istorijom kontaktiranja, dodelama i
              statusima.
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
