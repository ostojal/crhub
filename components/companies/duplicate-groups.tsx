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
import { Checkbox } from "@/components/ui/checkbox";
import { mergeCompanies, mergeContacts } from "@/lib/actions/companies";
import type { DuplicateItem } from "@/lib/companies/load";
import { MergeIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

const PORTION = 20;

// Grupe zapisa koji su verovatno isti. U svakoj se bira koji ostaje, a koji
// se spajaju u njega.
export function DuplicateGroups({
  kind,
  groups,
}: {
  kind: "companies" | "contacts";
  groups: DuplicateItem[][];
}) {
  const [limit, setLimit] = useState(PORTION);

  if (groups.length === 0) {
    return (
      <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
        {kind === "companies"
          ? "Nema firmi sa istim ili skoro istim nazivom."
          : "Nema kontakata sa istim mejlom ili istim imenom u istoj firmi."}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {groups.slice(0, limit).map((group) => (
        <Group
          key={group.map((item) => item.id).join("-")}
          kind={kind}
          items={group}
        />
      ))}
      {groups.length > limit && (
        <Button
          variant="outline"
          className="w-full"
          onClick={() => setLimit((value) => value + PORTION)}
        >
          Prikaži još ({groups.length - limit})
        </Button>
      )}
    </div>
  );
}

function Group({
  kind,
  items,
}: {
  kind: "companies" | "contacts";
  items: DuplicateItem[];
}) {
  const router = useRouter();
  const [keepId, setKeepId] = useState(items[0].id);
  const [excluded, setExcluded] = useState<ReadonlySet<number>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [isPending, startTransition] = useTransition();

  const keep = items.find((item) => item.id === keepId)!;
  const others = items.filter(
    (item) => item.id !== keepId && !excluded.has(item.id),
  );
  const name = `keep-${kind}-${items[0].id}`;

  const merge = () =>
    startTransition(async () => {
      const action = kind === "companies" ? mergeCompanies : mergeContacts;
      const result = await action(
        keepId,
        others.map((item) => item.id),
      );
      if (result.ok) toast.success(result.message);
      else toast.error(result.error);
      router.refresh();
    });

  return (
    <article className="rounded-xl border bg-card p-3 text-sm">
      <ul className="space-y-1">
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-3 py-1">
            <Checkbox
              className="mt-0.5"
              checked={item.id === keepId || !excluded.has(item.id)}
              disabled={item.id === keepId}
              aria-label={`Uključi u spajanje: ${item.title}`}
              onCheckedChange={(value) =>
                setExcluded((current) => {
                  const next = new Set(current);
                  if (value === true) next.delete(item.id);
                  else next.add(item.id);
                  return next;
                })
              }
            />
            <div className="min-w-0 flex-1">
              {kind === "contacts" ? (
                <ContactLink
                  contactId={item.id}
                  className="font-medium break-words underline-offset-4 hover:underline"
                >
                  {item.title}
                </ContactLink>
              ) : (
                <Link
                  href={item.href}
                  className="font-medium break-words underline-offset-4 hover:underline"
                >
                  {item.title}
                </Link>
              )}
              <p className="break-words text-muted-foreground">{item.detail}</p>
            </div>
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-muted-foreground pointer-coarse:min-h-10">
              <input
                type="radio"
                name={name}
                checked={item.id === keepId}
                onChange={() => setKeepId(item.id)}
                className="size-4 accent-primary"
              />
              Ostaje
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-end border-t pt-2">
        <Button
          size="sm"
          disabled={isPending || others.length === 0}
          onClick={() => setConfirming(true)}
        >
          {isPending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <MergeIcon data-icon="inline-start" />
          )}
          {isPending ? "Spajanje…" : "Spoji"}
        </Button>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Spojiti u „{keep.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {kind === "companies"
                ? `Kontakti i partnerstva firmi: ${others.map((o) => o.title).join(", ")} prelaze na „${keep.title}”, a stari nazivi nestaju. Ovo ne može da se vrati.`
                : `Istorija, mejlovi, zadaci i dodele prelaze na kontakt koji ostaje, a prazna polja se popunjavaju. Duplikati (${others.length}) idu u korpu, ali vraćanjem iz korpe istorija se ne razdvaja.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Odustani</AlertDialogCancel>
            <AlertDialogAction onClick={merge}>Spoji</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
