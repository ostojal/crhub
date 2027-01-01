"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ensureInterestTag } from "@/lib/actions/interest-tags";
import { MAX_CATEGORY_LABEL_CHARS, type InterestTag } from "@/lib/constants";
import { useState } from "react";

// Donja crta na početku: oznaka je slobodan tekst, pa se ne sme poklopiti
export const KEEP_TAG = "__keep";
export const NO_TAG = "__none";
const NEW_TAG = "__new";

// Izbor oznake u dijalozima: ponuđene, ili „Nova oznaka…” koja otvara polje za
// unos. `resolve` pri čuvanju vraća ključ oznake (i pravi je ako je nova);
// undefined = ne menjaj, null = bez oznake.
export function useInterestTag(initial: string) {
  const [value, setValue] = useState(initial);
  const [newLabel, setNewLabel] = useState("");

  const resolve = async (): Promise<
    | { ok: true; value: string | null | undefined }
    | { ok: false; error: string }
  > => {
    if (value === KEEP_TAG) return { ok: true, value: undefined };
    if (value === NO_TAG) return { ok: true, value: null };
    if (value === NEW_TAG) return ensureInterestTag(newLabel);
    return { ok: true, value };
  };

  return {
    resolve,
    // "Nova oznaka…" je izabrana, a naziv još nije upisan
    incomplete: value === NEW_TAG && !newLabel.trim(),
    field: { value, setValue, newLabel, setNewLabel },
  };
}

export function InterestTagField({
  id,
  field,
  tags,
  canCreate,
  allowKeep = false,
  allowNone = false,
}: {
  id: string;
  field: ReturnType<typeof useInterestTag>["field"];
  tags: InterestTag[];
  // Nove oznake dodaje samo admin, isto kao kategorije
  canCreate: boolean;
  allowKeep?: boolean;
  allowNone?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Oznaka interesovanja</Label>
      <Select value={field.value} onValueChange={field.setValue}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {allowKeep && <SelectItem value={KEEP_TAG}>Ne menjaj</SelectItem>}
          {allowNone && <SelectItem value={NO_TAG}>Bez oznake</SelectItem>}
          {tags.map((tag) => (
            <SelectItem key={tag.value} value={tag.value}>
              {tag.label}
            </SelectItem>
          ))}
          {canCreate && <SelectItem value={NEW_TAG}>Nova oznaka…</SelectItem>}
        </SelectContent>
      </Select>
      {field.value === NEW_TAG && (
        <Input
          autoFocus
          value={field.newLabel}
          onChange={(e) => field.setNewLabel(e.target.value)}
          maxLength={MAX_CATEGORY_LABEL_CHARS}
          placeholder="Upiši oznaku, npr. Traži ponudu na jesen"
          aria-label="Naziv nove oznake"
        />
      )}
    </div>
  );
}
