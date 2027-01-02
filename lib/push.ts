import "server-only";

import { isApnsConfigured, sendToIphone } from "@/lib/apns";
import { ROLES } from "@/lib/constants";
import type { Database } from "@/lib/database.types";
import { unreadEverywhere } from "@/lib/inbox-unread";
import { isOneOf } from "@/lib/validate";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendNotification, WebPushError } from "web-push";

type Client = SupabaseClient<Database>;

// Pamti koji red u push_subscriptions pripada ovom uređaju, da bi se pri
// odjavi znalo šta da se obriše
export const PUSH_COOKIE = "crhub_push";
export const PUSH_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

// Slanje ide iz cron posla koji ima ograničeno vreme
const TIMEOUT_MS = 4_000;
// Uređaj koji je ugašen duže od ovoga ne dobija staro obaveštenje
const TTL_SECONDS = 24 * 60 * 60;

export type PushDevice = {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushMessage = {
  title: string;
  body?: string | null;
  // Putanja koja se otvara na dodir
  url?: string | null;
  // Novo obaveštenje sa istom oznakom zamenjuje prethodno
  tag?: string | null;
  // Samo za aplikaciju na iPhone-u: poruka iz Inboxa na koju može da se
  // odgovori iz obaveštenja, i oznaka po kojoj se obaveštenja slažu u grupu
  inboxId?: number;
  thread?: string;
};

function vapidDetails() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.APP_URL;
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

// Null dok ključevi nisu podešeni — tada se push nigde ne nudi i ne šalje
export function pushPublicKey(): string | null {
  return vapidDetails()?.publicKey ?? null;
}

const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com"];
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

// Adresu šalje pretraživač, a server na nju šalje zahtev, pa se primaju samo
// poznati servisi (inače bi mogla da se podmetne interna adresa)
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    const { protocol, hostname, port } = new URL(value);
    return (
      protocol === "https:" &&
      port === "" &&
      (PUSH_HOSTS.includes(hostname) ||
        PUSH_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix)))
    );
  } catch {
    return false;
  }
}

export type PushResult = { ok: true } | { ok: false; error: string };

// Zastoj na mreži ili kod servisa; ostale greške bi se samo ponovile
function isTemporary(error: unknown): boolean {
  if (!(error instanceof WebPushError)) return true;
  return error.statusCode === 429 || error.statusCode >= 500;
}

// Nikad ne baca. „ok” znači da je servis (Apple, Google…) primio poruku, ne i
// da ju je uređaj prikazao.
export async function sendToDevice(
  supabase: Client,
  device: PushDevice,
  message: PushMessage,
): Promise<PushResult> {
  const vapid = vapidDetails();
  if (!vapid) return { ok: false, error: "VAPID ključevi nisu podešeni" };

  const send = () =>
    sendNotification(
      {
        endpoint: device.endpoint,
        keys: { p256dh: device.p256dh, auth: device.auth },
      },
      JSON.stringify(message),
      {
        vapidDetails: vapid,
        TTL: TTL_SECONDS,
        urgency: "high",
        timeout: TIMEOUT_MS,
      },
    );

  try {
    await send().catch((error) => {
      if (!isTemporary(error)) throw error;
      // Ako je prva ipak stigla, ista oznaka (tag) sprečava dva obaveštenja
      return send();
    });
    console.info(`[push] Uređaj ${device.id}: primljeno`);
    return { ok: true };
  } catch (error) {
    const status = error instanceof WebPushError ? error.statusCode : null;
    const reason =
      error instanceof WebPushError
        ? `${error.statusCode} ${error.body}`.trim().slice(0, 200)
        : error instanceof Error
          ? error.message
          : "nepoznata greška";
    console.error(`[push] Uređaj ${device.id}: ${reason}`);
    // Aplikacija je obrisana sa uređaja ili su obaveštenja ugašena
    if (status === 404 || status === 410) {
      await supabase.from("push_subscriptions").delete().eq("id", device.id);
    }
    return { ok: false, error: reason };
  }
}

// Svi uređaji datih ljudi. Nikad ne baca, iz istog razloga kao notify().
export async function pushToUsers(
  supabase: Client,
  userIds: number[],
  message: PushMessage,
): Promise<void> {
  if (userIds.length === 0) return;
  await Promise.all([
    pushToBrowsers(supabase, userIds, message),
    pushToIphones(supabase, userIds, message),
  ]);
}

async function pushToBrowsers(
  supabase: Client,
  userIds: number[],
  message: PushMessage,
): Promise<void> {
  if (!vapidDetails()) return;

  // Kome je ukinut pristup aplikaciji, ne sme više da dobija sadržaj mejlova
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth, users!inner(role)")
    .in("user_id", userIds)
    .in("users.role", [...ROLES]);
  if (error) {
    console.error(`[push] Čitanje uređaja nije uspelo: ${error.message}`);
    return;
  }

  await Promise.all(
    (data ?? []).map((device) => sendToDevice(supabase, device, message)),
  );
}

async function pushToIphones(
  supabase: Client,
  userIds: number[],
  message: PushMessage,
): Promise<void> {
  if (!isApnsConfigured()) return;

  const { data, error } = await supabase
    .from("apns_devices")
    .select("id, token, sandbox, user_id, users!inner(role)")
    .in("user_id", userIds)
    .in("users.role", [...ROLES]);
  if (error) {
    console.error(`[apns] Čitanje telefona nije uspelo: ${error.message}`);
    return;
  }

  // Broj na ikonici je isti za sve telefone jedne osobe
  const badges = new Map<number, Promise<number>>();
  await Promise.all(
    (data ?? []).map(async (device) => {
      const { role } = device.users;
      if (!role || !isOneOf(role, ROLES)) return;
      const badge =
        badges.get(device.user_id) ??
        unreadEverywhere(supabase, { id: device.user_id, role });
      badges.set(device.user_id, badge);
      await sendToIphone(supabase, device, message, await badge);
    }),
  );
}
