"use server";

import { checkRole } from "@/lib/dal";
import {
  isPushEndpoint,
  PUSH_COOKIE,
  PUSH_COOKIE_MAX_AGE,
  sendToDevice,
} from "@/lib/push";
import { formatDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { isId } from "@/lib/validate";
import { cookies } from "next/headers";

// base64url, onako kako ga daje PushSubscription.toJSON()
const KEY = /^[A-Za-z0-9_-]{16,200}={0,2}$/;

// Prijavljuje ovaj uređaj i odmah mu šalje probno obaveštenje, da se vidi da
// zaista stiže
export async function enablePush(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
}): Promise<ActionResult> {
  const me = await checkRole("admin", "editor", "user");
  if (!me) return { ok: false, error: "Nemaš dozvolu za ovu akciju." };

  const { endpoint, p256dh, auth } = input ?? {};
  if (
    !isPushEndpoint(endpoint) ||
    typeof p256dh !== "string" ||
    typeof auth !== "string" ||
    !KEY.test(p256dh) ||
    !KEY.test(auth)
  ) {
    return { ok: false, error: "Ovaj pretraživač nije podržan." };
  }

  const supabase = createClient();
  const { data: device, error } = await supabase
    .from("push_subscriptions")
    .upsert(
      { user_id: me.id, endpoint, p256dh, auth },
      { onConflict: "endpoint" },
    )
    .select("id, endpoint, p256dh, auth")
    .single();
  if (error || !device) {
    console.error(`[push] Upis uređaja nije uspeo: ${error?.message ?? ""}`);
    return { ok: false, error: "Uključivanje nije uspelo. Probaj ponovo." };
  }

  const delivered = await sendToDevice(supabase, device, {
    title: "Obaveštenja su uključena",
    body: "Ovde stižu novi odgovori na mejlove.",
    url: "/inbox",
    tag: "push-test",
  });
  if (!delivered.ok) {
    await supabase.from("push_subscriptions").delete().eq("id", device.id);
    return {
      ok: false,
      error: "Probno obaveštenje nije poslato. Proveri VAPID ključeve.",
    };
  }

  (await cookies()).set(PUSH_COOKIE, String(device.id), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: PUSH_COOKIE_MAX_AGE,
    secure: process.env.NODE_ENV === "production",
  });
  return { ok: true, message: "Obaveštenja su uključena na ovom uređaju." };
}

// Probno obaveštenje na sve uređaje ove osobe, sa ishodom za svaki — da se
// vidi da li se poruka gubi pri slanju ili je uređaj ne prikazuje
export async function testPush(): Promise<ActionResult> {
  const me = await checkRole("admin", "editor", "user");
  if (!me) return { ok: false, error: "Nemaš dozvolu za ovu akciju." };

  const supabase = createClient();
  const { data: devices, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth, created_at")
    .eq("user_id", me.id)
    .order("id");
  if (error) return { ok: false, error: "Čitanje uređaja nije uspelo." };
  if (devices.length === 0) {
    return { ok: false, error: "Nijedan uređaj nije prijavljen." };
  }

  const results = await Promise.all(
    devices.map(async (device) => {
      const since = formatDateTime(device.created_at);
      const result = await sendToDevice(supabase, device, {
        title: "Probno obaveštenje",
        body: `Za uređaj prijavljen ${since}`,
        url: "/inbox",
        tag: "push-test",
      });
      return {
        ok: result.ok,
        text: `Uređaj prijavljen ${since}: ${result.ok ? "poslato" : `greška (${result.error})`}`,
      };
    }),
  );
  const text = results.map((result) => result.text).join("\n");
  return results.every((result) => result.ok)
    ? { ok: true, message: text }
    : { ok: false, error: text };
}

// Zove se i pri odjavi: na uređaj sa kog se neko odjavio ne sme više da stiže
// sadržaj njegovih mejlova
export async function disablePush(): Promise<ActionResult> {
  const store = await cookies();
  const id = Number(store.get(PUSH_COOKIE)?.value);
  const me = await checkRole("admin", "editor", "user");

  if (me && isId(id)) {
    const { error } = await createClient()
      .from("push_subscriptions")
      .delete()
      .eq("id", id)
      .eq("user_id", me.id);
    if (error) {
      console.error(`[push] Brisanje uređaja nije uspelo: ${error.message}`);
      return { ok: false, error: "Isključivanje nije uspelo. Probaj ponovo." };
    }
  }

  store.delete(PUSH_COOKIE);
  return { ok: true, message: "Obaveštenja su isključena na ovom uređaju." };
}
