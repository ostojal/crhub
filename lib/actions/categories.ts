"use server";

import { CATEGORY_LIST } from "@/lib/categories";
import { checkRole } from "@/lib/dal";
import {
  createLabel,
  deleteLabel,
  moveLabel,
  updateLabel,
} from "@/lib/label-lists";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";
const UNKNOWN = "Nepoznata kategorija.";

export async function createCategory(
  label: string,
  color: string,
): Promise<ActionResult> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  return createLabel(CATEGORY_LIST, label, color);
}

// Ručno upisana kategorija na kontaktu: postojeća sa istim nazivom se koristi
export async function ensureCategory(
  label: string,
): Promise<{ ok: true; value: string } | { ok: false; error: string }> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  return createLabel(CATEGORY_LIST, label, null, true);
}

export async function updateCategory(
  value: string,
  label: string,
  color: string,
): Promise<ActionResult> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  if (typeof value !== "string" || !value) return { ok: false, error: UNKNOWN };
  return updateLabel(CATEGORY_LIST, value, label, color);
}

export async function deleteCategory(value: string): Promise<ActionResult> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  if (typeof value !== "string" || !value) return { ok: false, error: UNKNOWN };

  const { count } = await createClient()
    .from("contacts")
    .select("id", { count: "exact", head: true })
    .eq("category", value)
    .is("deleted_at", null);
  return deleteLabel(CATEGORY_LIST, value, count ?? 0);
}

export async function moveCategory(
  value: string,
  direction: -1 | 1,
): Promise<ActionResult> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  return moveLabel(CATEGORY_LIST, value, direction);
}
