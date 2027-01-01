"use client";

import { Spinner } from "@/components/ui/spinner";
import { CATEGORY_STYLES, CategoryBadge } from "@/components/category-badge";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createCategory,
  deleteCategory,
  moveCategory,
  updateCategory,
} from "@/lib/actions/categories";
import {
  createInterestTag,
  deleteInterestTag,
  moveInterestTag,
  updateInterestTag,
} from "@/lib/actions/interest-tags";
import {
  CATEGORY_COLOR_LABELS,
  CATEGORY_COLORS,
  MAX_CATEGORY_LABEL_CHARS,
  type CategoryColor,
  type LabelOption,
} from "@/lib/constants";
import type { ActionResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

// Kategorije kontakata i oznake interesovanja se uređuju na isti način
const KINDS = {
  category: {
    newTitle: "Nova kategorija",
    title: "Kategorije",
    editTitle: "Izmeni kategoriju",
    example: "npr. Medijski",
    empty: "Još nema nijedne kategorije.",
    deleteTitle: "Obriši kategoriju",
    without: "bez kategorije",
    unused: "Nijedan kontakt nije u ovoj kategoriji.",
    create: createCategory,
    update: updateCategory,
    remove: deleteCategory,
    move: moveCategory,
  },
  tag: {
    newTitle: "Nova oznaka",
    title: "Oznake",
    editTitle: "Izmeni oznaku",
    example: "npr. Traži ponudu na jesen",
    empty: "Još nema nijedne oznake.",
    deleteTitle: "Obriši oznaku",
    without: "bez oznake",
    unused: "Nijedan kontakt nema ovu oznaku.",
    create: createInterestTag,
    update: updateInterestTag,
    remove: deleteInterestTag,
    move: moveInterestTag,
  },
} as const;

// Prva boja koju još nijedna stavka ne koristi
function freeColor(items: LabelOption[]): CategoryColor {
  const used = new Set(items.map((c) => c.color));
  return CATEGORY_COLORS.find((color) => !used.has(color)) ?? "slate";
}

function ColorPicker({
  value,
  onChange,
}: {
  value: CategoryColor;
  onChange: (color: CategoryColor) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Boja">
      {CATEGORY_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          onClick={() => onChange(color)}
          className={cn(
            "rounded-full border px-2 py-0.5 text-xs font-medium transition-shadow pointer-coarse:px-3 pointer-coarse:py-2",
            CATEGORY_STYLES[color],
            value === color && "ring-2 ring-ring ring-offset-1",
          )}
        >
          {CATEGORY_COLOR_LABELS[color]}
        </button>
      ))}
    </div>
  );
}

export function LabelListSection({
  kind,
  items,
  counts,
}: {
  kind: keyof typeof KINDS;
  items: LabelOption[];
  // Koliko kontakata ima koju stavku, po ključu
  counts: Record<string, number>;
}) {
  const texts = KINDS[kind];
  const [label, setLabel] = useState("");
  const [color, setColor] = useState<CategoryColor>(() => freeColor(items));
  const [editing, setEditing] = useState<LabelOption | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editColor, setEditColor] = useState<CategoryColor>("slate");
  const [deleting, setDeleting] = useState<LabelOption | null>(null);
  const [isPending, startTransition] = useTransition();

  const run = (action: () => Promise<ActionResult>, onSuccess?: () => void) => {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        if (result.message) toast.success(result.message);
        onSuccess?.();
      } else {
        toast.error(result.error);
      }
    });
  };

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    run(
      () => texts.create(label, color),
      () => {
        setLabel("");
        setColor(freeColor([...items, { value: "", label, color }]));
      },
    );
  };

  const openEdit = (item: LabelOption) => {
    setEditing(item);
    setEditLabel(item.label);
    setEditColor(item.color);
  };

  const handleEdit = (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    run(
      () => texts.update(editing.value, editLabel, editColor),
      () => setEditing(null),
    );
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{texts.newTitle}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-48 flex-1 space-y-2">
                <Label htmlFor="new-label">Naziv</Label>
                <Input
                  id="new-label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  maxLength={MAX_CATEGORY_LABEL_CHARS}
                  placeholder={texts.example}
                  required
                />
              </div>
              <Button type="submit" disabled={isPending || !label.trim()}>
                <PlusIcon data-icon="inline-start" />
                Dodaj
              </Button>
            </div>
            <div className="space-y-2">
              <Label>Boja</Label>
              <ColorPicker value={color} onChange={setColor} />
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{texts.title}</CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{texts.empty}</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {items.map((item, index) => (
                <li
                  key={item.value}
                  className="flex flex-wrap items-center gap-2 p-3"
                >
                  <CategoryBadge category={item} />
                  <span className="text-xs text-muted-foreground">
                    {counts[item.value] ?? 0} kontakata
                  </span>
                  <div className="ms-auto flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Pomeri gore"
                      disabled={isPending || index === 0}
                      onClick={() => run(() => texts.move(item.value, -1))}
                    >
                      <ArrowUpIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Pomeri dole"
                      disabled={isPending || index === items.length - 1}
                      onClick={() => run(() => texts.move(item.value, 1))}
                    >
                      <ArrowDownIcon />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      onClick={() => openEdit(item)}
                    >
                      <PencilIcon data-icon="inline-start" />
                      Izmeni
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isPending}
                      onClick={() => setDeleting(item)}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      Obriši
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{texts.editTitle}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-label">Naziv</Label>
              <Input
                id="edit-label"
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
                maxLength={MAX_CATEGORY_LABEL_CHARS}
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Boja</Label>
              <ColorPicker value={editColor} onChange={setEditColor} />
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Otkaži
                </Button>
              </DialogClose>
              <Button type="submit" disabled={isPending || !editLabel.trim()}>
                {isPending && <Spinner data-icon="inline-start" />}
                {isPending ? "Čuvanje…" : "Sačuvaj"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {texts.deleteTitle} „{deleting?.label}”?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && (counts[deleting.value] ?? 0) > 0
                ? `${counts[deleting.value]} kontakata ostaće ${texts.without}. Sami kontakti se ne brišu.`
                : texts.unused}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Otkaži</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const target = deleting;
                if (target) run(() => texts.remove(target.value));
              }}
            >
              Obriši
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
