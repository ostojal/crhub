import "server-only";

import type { Database, NotificationKind } from "@/lib/database.types";
import { pushToUsers } from "@/lib/push";
import { createClient } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";

type Client = SupabaseClient<Database>;

export type NewNotification = {
  kind: NotificationKind;
  title: string;
  body?: string | null;
  href?: string | null;
  // Isti ključ se istoj osobi javlja samo jednom
  dedupeKey?: string | null;
  // Šalje se i na uređaje na kojima je push uključen; dodir otvara ovu putanju
  pushUrl?: string;
  // Poruka iz Inboxa: na iPhone-u dobija dugmad „Odgovori” i „Pročitano”
  inboxId?: number;
  // Obaveštenja sa istom oznakom se na iPhone-u slažu u jednu grupu
  pushThread?: string;
};

// Nikad ne baca: obaveštenje je dodatak, ne sme da obori posao koji ga šalje
export async function notify(
  supabase: Client,
  userIds: (number | null | undefined)[],
  item: NewNotification,
): Promise<void> {
  const ids = [...new Set(userIds.filter((id): id is number => !!id))];
  if (ids.length === 0) return;

  const { data: created, error } = await supabase
    .from("notifications")
    .upsert(
      ids.map((userId) => ({
        user_id: userId,
        kind: item.kind,
        title: item.title.slice(0, 200),
        body: item.body?.slice(0, 500) ?? null,
        href: item.href ?? null,
        dedupe_key: item.dedupeKey ?? null,
      })),
      { onConflict: "user_id,dedupe_key", ignoreDuplicates: true },
    )
    // Vraćaju se samo novi redovi, pa se ni push ne ponavlja
    .select("user_id");
  if (error) {
    console.error(`[notifications] Upis nije uspeo: ${error.message}`);
    return;
  }

  if (item.pushUrl) {
    await pushToUsers(
      supabase,
      (created ?? []).map((row) => row.user_id),
      {
        title: item.title.slice(0, 200),
        body: item.body?.slice(0, 500),
        url: item.pushUrl,
        tag: item.dedupeKey,
        inboxId: item.inboxId,
        thread: item.pushThread,
      },
    );
  }
}

// Admini i urednici — oni vide zajednički Inbox i kampanje
export async function managerIds(
  supabase: Client,
  roles: ("admin" | "editor")[] = ["admin", "editor"],
): Promise<number[]> {
  const { data } = await supabase.from("users").select("id").in("role", roles);
  return (data ?? []).map((row) => row.id);
}

const KEEP_DAYS = 90;

// Stara obaveštenja se brišu da tabela ne raste u nedogled
export async function pruneNotifications(): Promise<void> {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
  await createClient().from("notifications").delete().lt("created_at", cutoff);
}
