// Raspored CSV kolona po poljima i pretvaranje redova u kontakte i leadove.
// Koriste ga oba uvoza na sajtu (u pretraživaču) i uvoz iz aplikacije za
// iPhone (na serveru), pa ovde ne sme "server-only".

import type { ImportLeadRow } from "@/lib/actions/campaigns";
import { normalizeFieldKey } from "@/lib/campaigns/render";
import {
  guessEmailColumn,
  guessMapping,
  type LeadFieldKey,
} from "@/lib/campaigns/csv";
import {
  guessContactColumns,
  type ContactImportField,
  type ContactImportRow,
} from "@/lib/contacts/import-fields";
import {
  isFullNameField,
  splitFullName,
  withFullNameColumn,
  type FullNameField,
} from "@/lib/person-name";

export const SKIP_COLUMN = "skip";
export const CUSTOM_COLUMN = "custom";

export type ContactColumn =
  ContactImportField | FullNameField | typeof SKIP_COLUMN;
export type LeadColumn =
  LeadFieldKey | FullNameField | typeof CUSTOM_COLUMN | typeof SKIP_COLUMN;

function widthOf(rows: string[][]): number {
  return Math.max(0, ...rows.slice(0, 50).map((row) => row.length));
}

export function guessContactTargets(
  rows: string[][],
  hasHeader: boolean,
): ContactColumn[] {
  const cols = widthOf(rows);
  const data = hasHeader ? rows.slice(1) : rows;
  const guessed = hasHeader ? guessContactColumns(rows[0] ?? []) : [];
  let next: ContactColumn[] = Array.from(
    { length: cols },
    (_, i) => guessed[i] ?? SKIP_COLUMN,
  );
  if (hasHeader) {
    next = withFullNameColumn(next, rows[0] ?? [], data, SKIP_COLUMN);
  }
  // Kolona u kojoj su vrednosti mejlovi, i kad se zaglavlje ne prepozna
  if (!next.includes("email")) {
    const sample = data.slice(0, 20);
    for (let col = 0; col < cols; col += 1) {
      if (next[col] !== SKIP_COLUMN) continue;
      const hits = sample.filter((r) => /@/.test(r[col] ?? "")).length;
      if (hits >= Math.max(1, Math.floor(sample.length / 2))) {
        next[col] = "email";
        break;
      }
    }
  }
  return next;
}

export function buildContactRows(
  rows: string[][],
  targets: ContactColumn[],
): ContactImportRow[] {
  return rows
    .map((row) => {
      const contact: ContactImportRow = {};
      targets.forEach((target, i) => {
        const value = (row[i] ?? "").trim();
        if (target === SKIP_COLUMN || !value) return;
        if (!isFullNameField(target)) {
          contact[target] = value;
          return;
        }
        const name = splitFullName(value, target);
        if (name.first_name) contact.first_name = name.first_name;
        if (name.last_name) contact.last_name = name.last_name;
      });
      return contact;
    })
    .filter((contact) => Object.keys(contact).length > 0);
}

export function guessLeadTargets(
  rows: string[][],
  hasHeader: boolean,
): LeadColumn[] {
  const heads = hasHeader ? (rows[0] ?? []) : [];
  const data = hasHeader ? rows.slice(1) : rows;
  const mapping = hasHeader ? guessMapping(heads) : {};
  if (mapping.email === undefined) {
    const guess = guessEmailColumn(data);
    if (guess !== null && !Object.values(mapping).includes(guess)) {
      mapping.email = guess;
    }
  }
  const next: LeadColumn[] = Array.from({ length: widthOf(rows) }, () =>
    hasHeader ? CUSTOM_COLUMN : SKIP_COLUMN,
  );
  for (const [key, index] of Object.entries(mapping)) {
    if (index !== undefined) next[index] = key as LeadFieldKey;
  }
  if (!hasHeader) return next;
  // Kolone bez naziva nemaju smisla kao placeholder
  next.forEach((target, i) => {
    if (target === CUSTOM_COLUMN && !normalizeFieldKey(heads[i] ?? "")) {
      next[i] = SKIP_COLUMN;
    }
  });
  return withFullNameColumn<LeadColumn>(next, heads, data, SKIP_COLUMN);
}

export function buildLeadRows(
  rows: string[][],
  targets: LeadColumn[],
  headers: string[],
): ImportLeadRow[] {
  return rows.map((row) => {
    const lead: ImportLeadRow = { email: "" };
    const custom: Record<string, string> = {};
    targets.forEach((target, i) => {
      const value = (row[i] ?? "").trim();
      if (!value || target === SKIP_COLUMN) return;
      if (target === CUSTOM_COLUMN) {
        const key = normalizeFieldKey(headers[i] ?? "");
        if (key) custom[key] = value;
      } else if (isFullNameField(target)) {
        Object.assign(lead, splitFullName(value, target));
      } else {
        lead[target] = value;
      }
    });
    if (Object.keys(custom).length > 0) lead.custom = custom;
    return lead;
  });
}
