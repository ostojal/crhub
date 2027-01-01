"use client";

import { ContactLink } from "@/components/contact-link";
import { useProgress } from "@/lib/progress";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  purgeDeletedContacts,
  restoreDeletedContacts,
} from "@/lib/actions/contacts";
import { formatDateTime } from "@/lib/dates";
import { useRowSelect, withSelection } from "@/lib/use-row-select";
import { RotateCcwIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

export type TrashedContact = {
  id: number;
  name: string;
  detail: string | null;
  deletedAt: string;
  deletedBy: string | null;
  // Kontakt sa istim mejlom koji nije obrisan
  duplicateId: number | null;
};

export function TrashList({
  contacts,
  total,
}: {
  contacts: TrashedContact[];
  total: number;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [purging, setPurging] = useState(false);
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);

  const rowProps = useRowSelect({
    ids: contacts.map((c) => c.id),
    isSelected: (id) => selected.has(id),
    onChange: (on, off) =>
      setSelected((current) => withSelection(current, on, off)),
  });

  if (contacts.length === 0) {
    return (
      <p className="rounded-md border p-8 text-center text-sm text-muted-foreground">
        Korpa je prazna.
      </p>
    );
  }

  const ids = contacts.map((c) => c.id).filter((id) => selected.has(id));
  const allSelected = ids.length === contacts.length;

  const run = (action: typeof restoreDeletedContacts, targets: number[]) =>
    startTransition(async () => {
      const result = await action(targets);
      if (result.ok) {
        toast.success(result.message);
        setSelected(new Set());
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });

  return (
    <>
      <div className="mb-3 flex min-h-10 flex-wrap items-center gap-2">
        <label className="mr-auto flex cursor-pointer items-center gap-3 px-3 text-sm">
          <Checkbox
            checked={allSelected || (ids.length > 0 && "indeterminate")}
            onCheckedChange={(value) =>
              setSelected(
                new Set(value === true ? contacts.map((c) => c.id) : []),
              )
            }
          />
          {ids.length > 0
            ? `Izabrano: ${ids.length}`
            : `U korpi: ${total}. Izaberi sve na strani`}
        </label>
        {ids.length > 0 && (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={() => run(restoreDeletedContacts, ids)}
            >
              <RotateCcwIcon data-icon="inline-start" />
              Vrati
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={isPending}
              onClick={() => setPurging(true)}
            >
              <Trash2Icon data-icon="inline-start" />
              Obriši trajno
            </Button>
          </>
        )}
      </div>

      <ul className="divide-y rounded-md border">
        {contacts.map((contact) => (
          <li
            key={contact.id}
            className="flex items-start gap-3 p-3 text-sm"
            {...rowProps(contact.id)}
          >
            <Checkbox
              className="mt-0.5"
              checked={selected.has(contact.id)}
              aria-label={`Izaberi ${contact.name}`}
              onCheckedChange={(value) =>
                setSelected((current) => {
                  const next = new Set(current);
                  if (value === true) next.add(contact.id);
                  else next.delete(contact.id);
                  return next;
                })
              }
            />
            <div className="min-w-0 flex-1">
              <ContactLink
                contactId={contact.id}
                className="font-medium break-words underline-offset-4 hover:underline"
              >
                {contact.name}
              </ContactLink>
              {contact.detail && (
                <p className="break-words text-muted-foreground">
                  {contact.detail}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Obrisan {formatDateTime(contact.deletedAt)}
                {contact.deletedBy && ` · ${contact.deletedBy}`}
              </p>
              {contact.duplicateId && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-500">
                  Isti mejl već ima{" "}
                  <ContactLink
                    contactId={contact.duplicateId}
                    className="underline"
                  >
                    drugi kontakt
                  </ContactLink>
                  . Ako vratiš i ovaj, biće duplikat.
                </p>
              )}
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={isPending}
              aria-label={`Vrati ${contact.name}`}
              title="Vrati iz korpe"
              onClick={() => run(restoreDeletedContacts, [contact.id])}
            >
              <RotateCcwIcon />
            </Button>
          </li>
        ))}
      </ul>

      <AlertDialog open={purging} onOpenChange={setPurging}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Trajno obrisati izabrane kontakte ({ids.length})?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Brišu se i njihova istorija kontaktiranja, mejlovi, zadaci i
              statusi na svim projektima. Ovo ne može da se vrati.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Odustani</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isPending}
              onClick={() => run(purgeDeletedContacts, ids)}
            >
              Obriši trajno
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
