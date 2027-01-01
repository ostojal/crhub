import "server-only";

import {
  DEFAULT_CONTACT_CATEGORIES,
  type ContactCategory,
} from "@/lib/constants";
import { readLabels, type LabelList } from "@/lib/label-lists";
import { cache } from "react";

export const CATEGORY_LIST: LabelList = {
  table: "contact_categories",
  script: "db/contacts-categories.sql",
  nominative: "Kategorija",
  genitive: "kategorije",
  // "Medijski partner" → "medijski-partner"
  toValue: (label) =>
    label
      .toLowerCase()
      .replaceAll("đ", "dj")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40),
};

// Kategorije kontakata, redom kojim ih je admin poređao. Dok tabela ne
// postoji (db/contacts-categories.sql nije pokrenut) vraćaju se početne tri,
// da aplikacija radi kao i ranije.
export const getContactCategories = cache((): Promise<ContactCategory[]> =>
  readLabels(CATEGORY_LIST, DEFAULT_CONTACT_CATEGORIES),
);

export function categoryLabel(
  categories: ContactCategory[],
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  return categories.find((c) => c.value === value)?.label ?? null;
}
