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
import { ensureCategory } from "@/lib/actions/categories";
import {
  setContactsCategory,
  setContactsInterestTag,
} from "@/lib/actions/contacts";
import { ensureInterestTag } from "@/lib/actions/interest-tags";
import {
  MAX_CATEGORY_LABEL_CHARS,
  NO_CATEGORY_LABEL,
  type ContactCategory,
} from "@/lib/constants";
import { useProgress } from "@/lib/progress";
import { cn } from "@/lib/utils";
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import {
  useId,
  useOptimistic,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";

const NONE = "__none";

const KINDS = {
  tag: {
    title: "Oznaka interesovanja",
    change: "Promeni oznaku interesovanja",
    empty: "Oznaka",
    none: "Bez oznake",
    create: "Nova oznaka…",
    createTitle: "Nova oznaka interesovanja",
    field: "Oznaka",
    example: "npr. Traži ponudu na jesen",
    save: setContactsInterestTag,
    ensure: ensureInterestTag,
  },
  category: {
    title: "Kategorija",
    change: "Promeni kategoriju",
    empty: "Kategorija",
    none: NO_CATEGORY_LABEL,
    create: "Nova kategorija…",
    createTitle: "Nova kategorija",
    field: "Kategorija",
    example: "npr. Medijski partner",
    save: setContactsCategory,
    ensure: ensureCategory,
  },
} as const;

// Kategorija ili oznaka interesovanja: klik otvara spisak, kao kod statusa.
// Admin odatle može i da upiše novu, koja se dodaje na spisak. Sa `trigger`
// menja više izabranih kontakata odjednom (traka iznad tabele).
export function LabelPicker({
  kind,
  contactIds,
  value,
  options,
  canCreate,
  trigger,
  onDone,
}: {
  kind: keyof typeof KINDS;
  contactIds: number[];
  value?: string | null;
  options: ContactCategory[];
  canCreate: boolean;
  trigger?: ReactNode;
  onDone?: () => void;
}) {
  const text = KINDS[kind];
  const inputId = useId();
  const [shown, setShown] = useOptimistic(value ?? null);
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState("");

  const current = options.find((option) => option.value === shown) ?? null;

  const change = (next: string) => {
    const chosen = next === NONE ? null : next;
    // Izabrani kontakti imaju različite vrednosti, pa se tu uvek upisuje
    if (!trigger && chosen === shown) return;
    startTransition(async () => {
      if (!trigger) setShown(chosen);
      const result = await text.save(contactIds, chosen);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (trigger) toast.success(result.message);
      onDone?.();
    });
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const created = await text.ensure(label);
      const result = created.ok
        ? await text.save(contactIds, created.value)
        : created;
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.message);
      setCreating(false);
      setLabel("");
      onDone?.();
    });
  };

  return (
    <>
      <DropdownMenu>
        {trigger ? (
          <DropdownMenuTrigger asChild disabled={isPending}>
            {trigger}
          </DropdownMenuTrigger>
        ) : (
          <DropdownMenuTrigger
            className={cn(
              "inline-flex w-fit cursor-pointer items-center gap-0.5 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-wait pointer-coarse:min-h-7",
              isPending && "opacity-60",
            )}
            disabled={isPending}
            aria-label={`${text.title}: ${current?.label ?? "nema"}. Klikni za izmenu.`}
            title={text.change}
          >
            {current ? (
              <CategoryBadge category={current} />
            ) : (
              <span className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground">
                {text.empty}
              </span>
            )}
            <ChevronDownIcon
              aria-hidden
              className="size-3 text-muted-foreground"
            />
          </DropdownMenuTrigger>
        )}
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>{text.title}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={trigger ? "" : (shown ?? NONE)}
            onValueChange={change}
          >
            <DropdownMenuRadioItem value={NONE}>
              {text.none}
            </DropdownMenuRadioItem>
            {options.map((option) => (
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
                {text.create}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{text.createTitle}</DialogTitle>
            <DialogDescription>
              {contactIds.length > 1
                ? `Dodeljuje se izabranim kontaktima (${contactIds.length})`
                : "Dodeljuje se ovom kontaktu"}{" "}
              i ostaje na spisku za ostale. Naziv i boja se menjaju u
              Podešavanjima.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor={inputId}>{text.field}</Label>
              <Input
                id={inputId}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={MAX_CATEGORY_LABEL_CHARS}
                placeholder={text.example}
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
