import "server-only";

import type { CronName } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

// Cron zove svaki minut; posle ovoliko tišine nešto ne radi (pg_cron
// ugašen, pogrešna tajna, promenjena adresa aplikacije)
const STALE_MINUTES = 10;

const LABELS: Record<CronName, string> = {
  emails: "zakazani mejlovi, podsetnici i dnevni pregled",
  campaigns: "kampanje i čitanje odgovora",
};

export async function recordHeartbeat(
  name: CronName,
  error: string | null,
): Promise<void> {
  const { error: writeError } = await createClient()
    .from("cron_heartbeats")
    .upsert(
      {
        name,
        last_run_at: new Date().toISOString(),
        last_error: error?.slice(0, 500) ?? null,
      },
      { onConflict: "name" },
    );
  if (writeError) {
    console.error(`[cron] Upis poslednjeg poziva: ${writeError.message}`);
  }
}

export type CronProblem = {
  name: CronName;
  label: string;
  // null = nikad nije pozvan otkad postoji ova provera
  lastRunAt: string | null;
};

// Poslovi koji se ne javljaju. Računa se uživo, pri prikazu: cron koji ne radi
// ne može sam da javi da ne radi.
export async function staleCrons(): Promise<CronProblem[]> {
  const { data, error } = await createClient()
    .from("cron_heartbeats")
    .select("name, last_run_at");
  if (error) return [];

  const lastRun = new Map((data ?? []).map((row) => [row.name, row]));
  const cutoff = Date.now() - STALE_MINUTES * 60_000;

  return (Object.keys(LABELS) as CronName[]).flatMap((name) => {
    const at = lastRun.get(name)?.last_run_at ?? null;
    if (at && new Date(at).getTime() > cutoff) return [];
    return [{ name, label: LABELS[name], lastRunAt: at }];
  });
}
