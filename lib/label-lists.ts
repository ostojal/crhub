import "server-only";

import {
  CATEGORY_COLORS,
  MAX_CATEGORY_LABEL_CHARS,
  type LabelOption,
} from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";
import { cleanText, isOneOf } from "@/lib/validate";
import { revalidatePath } from "next/cache";

// Liste koje admin uređuje iz aplikacije: kategorije kontakata i oznake
// interesovanja. Tabele imaju isti oblik (value, label, color, position).
export type LabelList = {
  table: "contact_categories" | "interest_tags";
  // SQL skripta koja pravi tabelu
  script: string;
  // Obe reči su ženskog roda, pa rečenice ispod rade za obe
  nominative: string;
  genitive: string;
  // Trajni ključ koji se upisuje na kontakt
  toValue: (label: string) => string;
};

type Failure = { ok: false; error: string };

// Tabele se razlikuju samo po imenu; kast spaja uniju u jedan tip
function rowsOf(list: LabelList) {
  return createClient().from(list.table as "interest_tags");
}

// Postgres kod za nepostojeću tabelu
function isMissingTable(error: { code?: string } | null): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

function missingTable(list: LabelList): Failure {
  return {
    ok: false,
    error: `Tabela ne postoji — pokreni ${list.script} u Supabase SQL editoru.`,
  };
}

// Oznake i kategorije se vide na kontaktima, firmama, analitici i u kampanjama
function revalidateLabels() {
  revalidatePath("/", "layout");
}

// Redom kojim ih je admin poređao. Dok tabela ne postoji vraćaju se početne.
export async function readLabels(
  list: LabelList,
  defaults: LabelOption[],
): Promise<LabelOption[]> {
  const { data, error } = await rowsOf(list)
    .select("value, label, color")
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });

  if (error || !data) return defaults;

  return data.map((row) => ({
    value: row.value,
    label: row.label,
    color: isOneOf(row.color, CATEGORY_COLORS) ? row.color : "slate",
  }));
}

function validate(
  list: LabelList,
  rawLabel: string,
  color: string,
): { ok: true; label: string } | Failure {
  // Višak razmaka u sredini bi inače napravio naizgled isti naziv dvaput
  const label = cleanText(rawLabel, MAX_CATEGORY_LABEL_CHARS)?.replace(
    /\s+/g,
    " ",
  );
  if (!label) return { ok: false, error: `Upiši naziv ${list.genitive}.` };
  if (!isOneOf(color, CATEGORY_COLORS)) {
    return { ok: false, error: "Nepoznata boja." };
  }
  return { ok: true, label };
}

export async function createLabel(
  list: LabelList,
  rawLabel: string,
  // null = prva boja koju još niko ne koristi
  color: string | null,
  // Ručni unos na kontaktu: ako takva već postoji, koristi se ona
  reuse = false,
): Promise<{ ok: true; value: string; message: string } | Failure> {
  const checked = validate(list, rawLabel, color ?? CATEGORY_COLORS[0]);
  if (!checked.ok) return checked;
  const { label } = checked;

  const { data: existing, error: readError } = await rowsOf(list).select(
    "value, label, color, position",
  );
  if (isMissingTable(readError)) return missingTable(list);
  if (readError) return { ok: false, error: "Greška pri čitanju." };

  const rows = existing ?? [];
  const same = rows.find((r) => r.label.toLowerCase() === label.toLowerCase());
  if (same) {
    return reuse
      ? { ok: true, value: same.value, message: "" }
      : {
          ok: false,
          error: `${list.nominative} sa tim nazivom već postoji.`,
        };
  }

  const base = list.toValue(label) || list.nominative.toLowerCase();
  const taken = new Set(rows.map((r) => r.value));
  let value = base;
  for (let suffix = 2; taken.has(value); suffix++) value = `${base}-${suffix}`;

  const used = new Set(rows.map((r) => r.color));
  const { error } = await rowsOf(list).insert({
    value,
    label,
    color: color ?? CATEGORY_COLORS.find((c) => !used.has(c)) ?? "slate",
    position: Math.max(0, ...rows.map((r) => r.position)) + 1,
  });
  if (error) return { ok: false, error: "Greška pri dodavanju." };

  revalidateLabels();
  return {
    ok: true,
    value,
    message: `${list.nominative} „${label}” je dodata.`,
  };
}

export async function updateLabel(
  list: LabelList,
  value: string,
  rawLabel: string,
  color: string,
): Promise<{ ok: true; message: string } | Failure> {
  const checked = validate(list, rawLabel, color);
  if (!checked.ok) return checked;
  const { label } = checked;

  const { data: rows } = await rowsOf(list).select("value, label");
  const clash = (rows ?? []).some(
    (r) => r.value !== value && r.label.toLowerCase() === label.toLowerCase(),
  );
  if (clash) {
    return {
      ok: false,
      error: `${list.nominative} sa tim nazivom već postoji.`,
    };
  }

  const { data, error } = await rowsOf(list)
    .update({ label, color })
    .eq("value", value)
    .select("value")
    .maybeSingle();
  if (isMissingTable(error)) return missingTable(list);
  if (error) return { ok: false, error: "Greška pri čuvanju." };
  if (!data) return { ok: false, error: `${list.nominative} više ne postoji.` };

  revalidateLabels();
  return { ok: true, message: `${list.nominative} je sačuvana.` };
}

// Kontakti ostaju, samo bez nje (on delete set null u bazi)
export async function deleteLabel(
  list: LabelList,
  value: string,
  contactCount: number,
): Promise<{ ok: true; message: string } | Failure> {
  const { error } = await rowsOf(list).delete().eq("value", value);
  if (isMissingTable(error)) return missingTable(list);
  if (error) return { ok: false, error: "Greška pri brisanju." };

  revalidateLabels();
  return {
    ok: true,
    message: contactCount
      ? `${list.nominative} je obrisana; ${contactCount} kontakata je ostalo bez ${list.genitive}.`
      : `${list.nominative} je obrisana.`,
  };
}

// Pomera stavku gore/dole u redosledu (filteri, padajući meniji)
export async function moveLabel(
  list: LabelList,
  value: string,
  direction: -1 | 1,
): Promise<{ ok: true } | Failure> {
  if (direction !== -1 && direction !== 1) {
    return { ok: false, error: "Nepoznat smer." };
  }

  const { data, error } = await rowsOf(list)
    .select("value")
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (isMissingTable(error)) return missingTable(list);
  if (error || !data) return { ok: false, error: "Greška pri čitanju." };

  const order = data.map((r) => r.value);
  const index = order.indexOf(value);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= order.length) return { ok: true };

  [order[index], order[target]] = [order[target], order[index]];

  // Pozicije se prepisuju redom, pa se usput ispravljaju i duplikati
  const results = await Promise.all(
    order.map((v, i) =>
      rowsOf(list)
        .update({ position: i + 1 })
        .eq("value", v),
    ),
  );
  if (results.some((r) => r.error)) {
    return { ok: false, error: "Greška pri promeni redosleda." };
  }

  revalidateLabels();
  return { ok: true };
}
