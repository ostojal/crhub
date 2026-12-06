import "server-only";

import type { Database } from "@/lib/database.types";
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
