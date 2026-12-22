"use server";

import { CATEGORY_COLORS, MAX_CATEGORY_LABEL_CHARS } from "@/lib/constants";
import { checkRole } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { cleanText, isOneOf } from "@/lib/validate";
import { revalidatePath } from "next/cache";

const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";
const MISSING_TABLE =
  "Tabela kategorija ne postoji — pokreni db/contacts-categories.sql u Supabase SQL editoru.";

// Kategorije se vide na kontaktima, firmama, analitici i u kampanjama
function revalidateCategories() {
  revalidatePath("/", "layout");
}

// Postgres kod za nepostojeću tabelu
function isMissingTable(error: { code?: string } | null): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

// "Medijski partner" → "medijski-partner" — trajni ključ u contacts.category
function toValue(label: string): string {
  return label
    .toLowerCase()
    .replaceAll("đ", "dj")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function validate(
  rawLabel: string,
  color: string,
): { ok: true; label: string } | { ok: false; error: string } {
  const label = cleanText(rawLabel, MAX_CATEGORY_LABEL_CHARS);
  if (!label) return { ok: false, error: "Upiši naziv kategorije." };
  if (!isOneOf(color, CATEGORY_COLORS)) {
    return { ok: false, error: "Nepoznata boja." };
  }
  return { ok: true, label };
}

export async function createCategory(
  rawLabel: string,
  color: string,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  const checked = validate(rawLabel, color);
  if (!checked.ok) return checked;
  const { label } = checked;

  const supabase = createClient();
  const { data: existing, error: readError } = await supabase
    .from("contact_categories")
    .select("value, label, position");
  if (isMissingTable(readError)) return { ok: false, error: MISSING_TABLE };
  if (readError) return { ok: false, error: "Greška pri čitanju kategorija." };

  const rows = existing ?? [];
  if (rows.some((r) => r.label.toLowerCase() === label.toLowerCase())) {
    return { ok: false, error: "Kategorija sa tim nazivom već postoji." };
  }

  const base = toValue(label) || "kategorija";
  const taken = new Set(rows.map((r) => r.value));
  let value = base;
  for (let suffix = 2; taken.has(value); suffix++) value = `${base}-${suffix}`;

  const position = Math.max(0, ...rows.map((r) => r.position)) + 1;

  const { error } = await supabase
    .from("contact_categories")
    .insert({ value, label, color, position });
  if (error) return { ok: false, error: "Greška pri dodavanju kategorije." };

  revalidateCategories();
  return { ok: true, message: `Kategorija „${label}” je dodata.` };
}

export async function updateCategory(
  value: string,
  rawLabel: string,
  color: string,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (typeof value !== "string" || !value) {
    return { ok: false, error: "Nepoznata kategorija." };
  }

  const checked = validate(rawLabel, color);
  if (!checked.ok) return checked;
  const { label } = checked;

  const supabase = createClient();
  const { data: clash } = await supabase
    .from("contact_categories")
    .select("value")
    .ilike("label", label.replace(/[%_\\]/g, "\\$&"))
    .neq("value", value)
    .limit(1);
  if (clash?.length) {
    return { ok: false, error: "Kategorija sa tim nazivom već postoji." };
  }

  const { data, error } = await supabase
    .from("contact_categories")
    .update({ label, color })
    .eq("value", value)
    .select("value")
    .maybeSingle();
  if (isMissingTable(error)) return { ok: false, error: MISSING_TABLE };
  if (error) return { ok: false, error: "Greška pri čuvanju kategorije." };
  if (!data) return { ok: false, error: "Kategorija više ne postoji." };

  revalidateCategories();
  return { ok: true, message: "Kategorija je sačuvana." };
}

// Kontakti iz obrisane kategorije ostaju, samo bez kategorije (on delete
// set null u bazi)
export async function deleteCategory(value: string): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (typeof value !== "string" || !value) {
    return { ok: false, error: "Nepoznata kategorija." };
  }

  const supabase = createClient();
  const { count } = await supabase
    .from("contacts")
    .select("id", { count: "exact", head: true })
    .eq("category", value)
    .is("deleted_at", null);

  const { error } = await supabase
    .from("contact_categories")
    .delete()
    .eq("value", value);
  if (isMissingTable(error)) return { ok: false, error: MISSING_TABLE };
  if (error) return { ok: false, error: "Greška pri brisanju kategorije." };

  revalidateCategories();
  return {
    ok: true,
    message: count
      ? `Kategorija je obrisana; ${count} kontakata je ostalo bez kategorije.`
      : "Kategorija je obrisana.",
  };
}

// Pomera kategoriju gore/dole u redosledu (filteri, padajući meniji)
export async function moveCategory(
  value: string,
  direction: -1 | 1,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (direction !== -1 && direction !== 1) {
    return { ok: false, error: "Nepoznat smer." };
  }

  const supabase = createClient();
  const { data, error } = await supabase
    .from("contact_categories")
    .select("value")
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (isMissingTable(error)) return { ok: false, error: MISSING_TABLE };
  if (error || !data) return { ok: false, error: "Greška pri čitanju." };

  const order = data.map((r) => r.value);
  const index = order.indexOf(value);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= order.length) return { ok: true };

  [order[index], order[target]] = [order[target], order[index]];

  // Pozicije se prepisuju redom, pa se usput ispravljaju i duplikati
  const results = await Promise.all(
    order.map((v, i) =>
      supabase
        .from("contact_categories")
        .update({ position: i + 1 })
        .eq("value", v),
    ),
  );
  if (results.some((r) => r.error)) {
    return { ok: false, error: "Greška pri promeni redosleda." };
  }

  revalidateCategories();
  return { ok: true };
}
