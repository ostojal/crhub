import { staleCrons } from "@/lib/cron-heartbeat";
import { getCurrentUser } from "@/lib/dal";
import { formatDateTime } from "@/lib/dates";
import { unreadEverywhere, unreadInProject } from "@/lib/inbox-unread";
import { isIosApp } from "@/lib/ios/app";
import { getActiveProject } from "@/lib/projects";
import { PUSH_COOKIE, pushPublicKey } from "@/lib/push";
import { createClient } from "@/lib/supabase/server";
import type { NotificationsPayload } from "@/lib/types";
import { isId } from "@/lib/validate";
import { cookies } from "next/headers";

const LIMIT = 30;

// Zvonce u zaglavlju ga zove povremeno, dok je kartica otvorena
export async function GET() {
  const [me, project] = await Promise.all([
    getCurrentUser(),
    getActiveProject(),
  ]);
  if (!me) return Response.json({ error: "unauthorized" }, { status: 401 });

  const supabase = createClient();
  const publicKey = pushPublicKey();
  const deviceId = Number((await cookies()).get(PUSH_COOKIE)?.value);
  const isApp = await isIosApp();
  const [{ data }, { count }, crons, device, inboxUnread, badge] =
    await Promise.all([
      supabase
        .from("notifications")
        .select("id, kind, title, body, href, read_at, created_at")
        .eq("user_id", me.id)
        .order("created_at", { ascending: false })
        .limit(LIMIT),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", me.id)
        .is("read_at", null),
      me.role === "admin" ? staleCrons() : [],
      publicKey && isId(deviceId)
        ? supabase
            .from("push_subscriptions")
            .select("id")
            .eq("id", deviceId)
            .eq("user_id", me.id)
            .maybeSingle()
        : null,
      project ? unreadInProject(supabase, me, project.id) : 0,
      isApp ? unreadEverywhere(supabase, me) : null,
    ]);

  const payload: NotificationsPayload = {
    unread: count ?? 0,
    inboxUnread,
    badge,
    items: (data ?? []).map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      href: row.href,
      read: row.read_at !== null,
      createdAt: row.created_at,
    })),
    alerts: crons.map((cron) => ({
      title: "Automatski poslovi ne rade",
      body: `${cron.label.charAt(0).toUpperCase()}${cron.label.slice(1)}: ${
        cron.lastRunAt
          ? `poslednji put ${formatDateTime(cron.lastRunAt)}`
          : "nijedan poziv do sada"
      }. Proveri cron posao u Supabase-u i tajnu CRON_SECRET.`,
    })),
    push: publicKey ? { publicKey, enabled: !!device?.data } : null,
  };
  return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
}
