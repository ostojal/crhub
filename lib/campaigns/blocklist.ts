import "server-only";

import type { BlocklistRow, Database } from "@/lib/database.types";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { SupabaseClient } from "@supabase/supabase-js";

type Client = SupabaseClient<Database>;

export type Blocklist = { has(email: string): boolean };

export async function loadBlocklist(supabase: Client): Promise<Blocklist> {
  const data = await fetchAll((from, to) =>
    supabase
      .from("email_blocklist")
      .select("value")
      .order("id")
      .range(from, to),
  );

  const values = new Set(data.map((row) => row.value.toLowerCase()));

  return {
    has(email: string) {
      const lower = email.toLowerCase();
      const domain = lower.split("@")[1] ?? "";
      return values.has(lower) || (!!domain && values.has(domain));
    },
  };
}

export type BlockReason = BlocklistRow["reason"];

export type BlockedAddress = { reason: BlockReason; since: string };

const LOOKUP_CHUNK = 100;

// Koje od ovih adresa su blokirane (same ili ceo njihov domen) i zašto.
// Za prikaz u listama i upozorenje pre ručnog slanja — čita samo ono što
// treba, ne celu blok listu. Ključ je adresa malim slovima.
export async function findBlocked(
  supabase: Client,
  emails: (string | null | undefined)[],
): Promise<Map<string, BlockedAddress>> {
  const addresses = [
    ...new Set(emails.map((e) => e?.trim().toLowerCase() ?? "")),
  ].filter((e) => e.includes("@"));
  const blocked = new Map<string, BlockedAddress>();
  if (addresses.length === 0) return blocked;

  const values = [
    ...new Set(addresses.flatMap((e) => [e, e.split("@")[1] ?? ""])),
  ].filter(Boolean);

  const parts: string[][] = [];
  for (let i = 0; i < values.length; i += LOOKUP_CHUNK) {
    parts.push(values.slice(i, i + LOOKUP_CHUNK));
  }
  const results = await Promise.all(
    parts.map((part) =>
      supabase
        .from("email_blocklist")
        .select("value, reason, created_at")
        .in("value", part),
    ),
  );

  const byValue = new Map<string, BlockedAddress>();
  for (const { data } of results) {
    for (const row of data ?? []) {
      byValue.set(row.value.toLowerCase(), {
        reason: row.reason,
        since: row.created_at,
      });
    }
  }

  for (const address of addresses) {
    const hit =
      byValue.get(address) ?? byValue.get(address.split("@")[1] ?? "");
    if (hit) blocked.set(address, hit);
  }
  return blocked;
}

export async function addToBlocklist(
  supabase: Client,
  value: string,
  reason: "manual" | "unsubscribe" | "bounce",
  createdBy: string | null = null,
): Promise<void> {
  const { error } = await supabase
    .from("email_blocklist")
    .insert({ value: value.toLowerCase(), reason, created_by: createdBy });

  // 23505 = već je na listi
  if (error && error.code !== "23505") {
    console.error(`[blocklist] Upis nije uspeo: ${error.message}`);
  }
}
