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
  CATEGORY_COLOR_LABELS,
  CATEGORY_COLORS,
  MAX_CATEGORY_LABEL_CHARS,
  type CategoryColor,
  type ContactCategory,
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

// Prva boja koju još nijedna kategorija ne koristi
function freeColor(categories: ContactCategory[]): CategoryColor {
  const used = new Set(categories.map((c) => c.color));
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

export function CategoriesSection({
  categories,
  counts,
}: {
  categories: ContactCategory[];
  counts: Record<string, number>;
}) {
  const [label, setLabel] = useState("");
  const [color, setColor] = useState<CategoryColor>(() =>
    freeColor(categories),
  );
  const [editing, setEditing] = useState<ContactCategory | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editColor, setEditColor] = useState<CategoryColor>("slate");
  const [deleting, setDeleting] = useState<ContactCategory | null>(null);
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
      () => createCategory(label, color),
      () => {
        setLabel("");
        setColor(freeColor([...categories, { value: "", label, color }]));
      },
    );
  };

  const openEdit = (category: ContactCategory) => {
    setEditing(category);
    setEditLabel(category.label);
    setEditColor(category.color);
  };

  const handleEdit = (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    run(
      () => updateCategory(editing.value, editLabel, editColor),
      () => setEditing(null),
    );
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Nova kategorija</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-48 flex-1 space-y-2">
                <Label htmlFor="new-category">Naziv</Label>
                <Input
                  id="new-category"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  maxLength={MAX_CATEGORY_LABEL_CHARS}
                  placeholder="npr. Medijski"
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
          <CardTitle>Kategorije</CardTitle>
        </CardHeader>
        <CardContent>
          {categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Još nema nijedne kategorije.
            </p>
          ) : (
            <ul className="divide-y rounded-md border">
              {categories.map((category, index) => (
                <li
                  key={category.value}
                  className="flex flex-wrap items-center gap-2 p-3"
                >
                  <CategoryBadge category={category} />
                  <span className="text-xs text-muted-foreground">
                    {counts[category.value] ?? 0} kontakata
                  </span>
                  <div className="ms-auto flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Pomeri gore"
                      disabled={isPending || index === 0}
                      onClick={() =>
                        run(() => moveCategory(category.value, -1))
                      }
                    >
                      <ArrowUpIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Pomeri dole"
                      disabled={isPending || index === categories.length - 1}
                      onClick={() => run(() => moveCategory(category.value, 1))}
                    >
                      <ArrowDownIcon />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      onClick={() => openEdit(category)}
                    >
                      <PencilIcon data-icon="inline-start" />
                      Izmeni
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isPending}
                      onClick={() => setDeleting(category)}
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
            <DialogTitle>Izmeni kategoriju</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-category">Naziv</Label>
              <Input
                id="edit-category"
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
              Obriši kategoriju „{deleting?.label}”?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && (counts[deleting.value] ?? 0) > 0
                ? `${counts[deleting.value]} kontakata ostaće bez kategorije. Sami kontakti se ne brišu.`
                : "Nijedan kontakt nije u ovoj kategoriji."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Otkaži</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const target = deleting;
                if (target) run(() => deleteCategory(target.value));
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
