import "server-only";

import {
  CATEGORY_COLORS,
  DEFAULT_CONTACT_CATEGORIES,
  type ContactCategory,
} from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";
import { isOneOf } from "@/lib/validate";
import { cache } from "react";

// Kategorije kontakata, redom kojim ih je admin poređao. Dok tabela ne
// postoji (db/contacts-categories.sql nije pokrenut) vraćaju se početne tri,
// da aplikacija radi kao i ranije.
export const getContactCategories = cache(
  async (): Promise<ContactCategory[]> => {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("contact_categories")
      .select("value, label, color")
      .order("position", { ascending: true })
      .order("created_at", { ascending: true });

    if (error || !data) return DEFAULT_CONTACT_CATEGORIES;

    return data.map((row) => ({
      value: row.value,
      label: row.label,
      color: isOneOf(row.color, CATEGORY_COLORS) ? row.color : "slate",
    }));
  },
);

export function categoryLabel(
  categories: ContactCategory[],
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  return categories.find((c) => c.value === value)?.label ?? null;
}
