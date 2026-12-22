"use server";

import { getCurrentUser } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import { isId } from "@/lib/validate";

// Bez id-jeva: označava sve kao pročitane
export async function markNotificationsRead(ids?: number[]): Promise<void> {
  const me = await getCurrentUser();
  if (!me) return;

  let query = createClient()
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", me.id)
    .is("read_at", null);
  if (ids) {
    const valid = ids.filter(isId).slice(0, 200);
    if (valid.length === 0) return;
    query = query.in("id", valid);
  }
  await query;
}
