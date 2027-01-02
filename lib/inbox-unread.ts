import "server-only";

import type { Role } from "@/lib/constants";
import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";

type Reader = { id: number; role: Role };

// Nepročitane poruke koje osoba sme da vidi u jednom projektu, po istom
// pravilu kao strana Inbox: korisnik samo svoje
export async function unreadInProject(
  supabase: SupabaseClient<Database>,
  user: Reader,
  projectId: number,
): Promise<number> {
  let query = supabase
    .from("inbox_messages")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .eq("is_read", false);
  if (user.role === "user") query = query.eq("user_id", user.id);
  return (await query).count ?? 0;
}

// Broj na ikonici aplikacije: svi projekti osim arhiviranih, čiji Inbox ne
// može ni da se otvori
export async function unreadEverywhere(
  supabase: SupabaseClient<Database>,
  user: Reader,
): Promise<number> {
  let query = supabase
    .from("inbox_messages")
    .select("id, projects!inner(archived)", { count: "exact", head: true })
    .eq("projects.archived", false)
    .eq("is_read", false);
  if (user.role === "user") query = query.eq("user_id", user.id);
  return (await query).count ?? 0;
}
