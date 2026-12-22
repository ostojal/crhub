import "server-only";

import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";

// Svi koji imaju pristup aplikaciji, za padajuće liste
export async function getTeam(
  supabase: SupabaseClient<Database>,
): Promise<{ id: number; name: string }[]> {
  const { data } = await supabase
    .from("users")
    .select("id, full_name, email")
    .not("role", "is", null)
    .order("full_name", { ascending: true });

  return (data ?? []).map((user) => ({
    id: user.id,
    name: user.full_name || user.email || `Korisnik #${user.id}`,
  }));
}

// Mejl → ime, za prikaz ko je napravio izmenu
export async function getTeamNames(
  supabase: SupabaseClient<Database>,
): Promise<Record<string, string>> {
  const { data } = await supabase.from("users").select("full_name, email");
  return Object.fromEntries(
    (data ?? []).flatMap((user) =>
      user.email && user.full_name
        ? [[user.email.toLowerCase(), user.full_name]]
        : [],
    ),
  );
}
