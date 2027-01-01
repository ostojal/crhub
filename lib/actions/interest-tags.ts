"use server";

import { checkRole } from "@/lib/dal";
import { INTEREST_TAG_LIST } from "@/lib/interest-tags";
import {
  createLabel,
  deleteLabel,
  moveLabel,
  updateLabel,
} from "@/lib/label-lists";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";

// Spisak oznaka uređuje admin, isto kao kategorije
const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";
const UNKNOWN = "Nepoznata oznaka.";

export async function createInterestTag(
  label: string,
  color: string,
): Promise<ActionResult> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  return createLabel(INTEREST_TAG_LIST, label, color);
}

// Ručno upisana oznaka na kontaktu: postojeća sa istim nazivom se koristi, a
// nova se dodaje na spisak. Vraća ključ za upis na kontakt.
export async function ensureInterestTag(
  label: string,
): Promise<{ ok: true; value: string } | { ok: false; error: string }> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  return createLabel(INTEREST_TAG_LIST, label, null, true);
}

export async function updateInterestTag(
  value: string,
  label: string,
  color: string,
): Promise<ActionResult> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  if (typeof value !== "string" || !value) return { ok: false, error: UNKNOWN };
  return updateLabel(INTEREST_TAG_LIST, value, label, color);
}

export async function deleteInterestTag(value: string): Promise<ActionResult> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  if (typeof value !== "string" || !value) return { ok: false, error: UNKNOWN };

  const { count } = await createClient()
    .from("contact_status")
    .select("id, contacts!inner(id)", { count: "exact", head: true })
    .eq("interest_tag", value)
    .is("contacts.deleted_at", null);
  return deleteLabel(INTEREST_TAG_LIST, value, count ?? 0);
}

export async function moveInterestTag(
  value: string,
  direction: -1 | 1,
): Promise<ActionResult> {
  if (!(await checkRole("admin"))) return { ok: false, error: NO_PERMISSION };
  return moveLabel(INTEREST_TAG_LIST, value, direction);
}
