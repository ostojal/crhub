"use client";

import { CategoryBadge } from "@/components/category-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { setContactInterestTag } from "@/lib/actions/contacts";
import { ensureInterestTag } from "@/lib/actions/interest-tags";
import { MAX_CATEGORY_LABEL_CHARS, type InterestTag } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import { useOptimistic, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

const NONE = "__none";

// Oznaka interesovanja na kontaktu: klik otvara spisak, kao kod statusa. Admin
// odatle može i da upiše novu oznaku, koja se dodaje na spisak.
export function InterestPicker({
  contactId,
  tag,
  tags,
  canCreate,
}: {
  contactId: number;
  tag: string | null | undefined;
  tags: InterestTag[];
  canCreate: boolean;
}) {
  const [shown, setShown] = useOptimistic(tag ?? null);
  const [isPending, startTransition] = useTransition();
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState("");

  const current = tags.find((t) => t.value === shown) ?? null;

  const change = (next: string) => {
    const value = next === NONE ? null : next;
    if (value === shown) return;
    startTransition(async () => {
      setShown(value);
      const result = await setContactInterestTag(contactId, value);
      if (!result.ok) toast.error(result.error);
    });
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const created = await ensureInterestTag(label);
      const result = created.ok
        ? await setContactInterestTag(contactId, created.value)
        : created;
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Oznaka je sačuvana.");
      setCreating(false);
      setLabel("");
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className={cn(
            "inline-flex w-fit cursor-pointer items-center gap-0.5 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-wait pointer-coarse:min-h-7",
            isPending && "opacity-60",
          )}
          disabled={isPending}
          aria-label={`Oznaka interesovanja: ${current?.label ?? "nema"}. Klikni za izmenu.`}
          title="Promeni oznaku interesovanja"
        >
          {current ? (
            <CategoryBadge category={current} />
          ) : (
            <span className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground">
              Oznaka
            </span>
          )}
          <ChevronDownIcon
            aria-hidden
            className="size-3 text-muted-foreground"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Oznaka interesovanja</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={shown ?? NONE} onValueChange={change}>
            <DropdownMenuRadioItem value={NONE}>
              Bez oznake
            </DropdownMenuRadioItem>
            {tags.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                <CategoryBadge category={option} />
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {canCreate && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setCreating(true)}>
                <PlusIcon />
                Nova oznaka…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nova oznaka interesovanja</DialogTitle>
            <DialogDescription>
              Dodeljuje se ovom kontaktu i ostaje na spisku za ostale. Naziv i
              boja se menjaju u Podešavanjima.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor={`new-tag-${contactId}`}>Oznaka</Label>
              <Input
                id={`new-tag-${contactId}`}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={MAX_CATEGORY_LABEL_CHARS}
                placeholder="npr. Traži ponudu na jesen"
                required
              />
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Otkaži
                </Button>
              </DialogClose>
              <Button type="submit" disabled={isPending || !label.trim()}>
                {isPending && <Spinner data-icon="inline-start" />}
                {isPending ? "Čuvanje…" : "Dodaj"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
