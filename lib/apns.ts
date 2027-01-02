import "server-only";

import type { Database } from "@/lib/database.types";
import type { PushMessage, PushResult } from "@/lib/push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { connect, type ClientHttp2Session } from "node:http2";

// Obaveštenja za aplikaciju na iPhone-u (ios/), pravo preko Apple-a. Telefon
// ih prikazuje i kad je aplikacija zatvorena, sa brojem na ikonici i dugmadima
// „Odgovori” i „Pročitano”.

type Client = SupabaseClient<Database>;

export const APNS_COOKIE = "crhub_apns";

const PRODUCTION = "https://api.push.apple.com";
const SANDBOX = "https://api.sandbox.push.apple.com";

// Slanje ide iz cron posla koji ima ograničeno vreme
const TIMEOUT_MS = 4_000;
// Telefon koji je ugašen duže od ovoga ne dobija staro obaveštenje
const TTL_SECONDS = 24 * 60 * 60;
// Apple traži da potpis bude mlađi od sata, a da se ne pravi češće od 20 minuta
const JWT_MAX_AGE_MS = 50 * 60_000;
// Ceo sadržaj sme do 4096 bajtova; ovo ostavlja dovoljno mesta za ostalo
const MAX_BODY_CHARS = 500;

export type ApnsDevice = { id: number; token: string; sandbox: boolean };

export function isApnsToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64,200}$/.test(value);
}

function config() {
  const teamId = process.env.APNS_TEAM_ID?.trim();
  const keyId = process.env.APNS_KEY_ID?.trim();
  const bundleId = process.env.APNS_BUNDLE_ID?.trim();
  const privateKey = process.env.APNS_PRIVATE_KEY?.trim();
  if (!teamId || !keyId || !bundleId || !privateKey) return null;
  return { teamId, keyId, bundleId, privateKey };
}

export function isApnsConfigured(): boolean {
  return config() !== null;
}

type Config = NonNullable<ReturnType<typeof config>>;

// Pri lepljenju na Vercel se lako izgube novi redovi ili redovi BEGIN/END, ili
// se dodaju navodnici, pa se uzima samo sadržaj ključa između njih
function readKey(value: string): KeyObject {
  const content = value
    .replace(/-----[^-]*-----/g, "")
    .replace(/\\[nr]/g, "")
    .replace(/[^A-Za-z0-9+/=]/g, "");
  try {
    return createPrivateKey({
      key: Buffer.from(content, "base64"),
      format: "der",
      type: "pkcs8",
    });
  } catch {
    throw new Error(
      "APNS_PRIVATE_KEY nije ispravan. Upiši ceo sadržaj .p8 fajla",
    );
  }
}

let cachedJwt: { value: string; createdAt: number } | null = null;

function providerJwt({ teamId, keyId, privateKey }: Config): string {
  if (cachedJwt && Date.now() - cachedJwt.createdAt < JWT_MAX_AGE_MS) {
    return cachedJwt.value;
  }
  const now = Date.now();
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({ alg: "ES256", kid: keyId })}.${part({
    iss: teamId,
    iat: Math.floor(now / 1000),
  })}`;
  const signature = sign("sha256", Buffer.from(unsigned), {
    key: readKey(privateKey),
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  cachedJwt = { value: `${unsigned}.${signature}`, createdAt: now };
  return cachedJwt.value;
}

function payload(message: PushMessage, badge: number | null): string {
  return JSON.stringify({
    aps: {
      alert: {
        title: message.title,
        ...(message.body && { body: message.body.slice(0, MAX_BODY_CHARS) }),
      },
      sound: "default",
      ...(badge !== null && { badge }),
      // Dugmad postoje samo na porukama iz Inboxa (ios/CRHub/Push.swift)
      ...(message.inboxId && { category: "INBOX" }),
      ...(message.thread && { "thread-id": message.thread }),
    },
    url: message.url ?? "/",
    ...(message.inboxId && { inboxId: message.inboxId }),
  });
}

type Response = { status: number; reason: string };

function post(
  session: ClientHttp2Session,
  headers: Record<string, string>,
  body: string,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = session.request({ ":method": "POST", ...headers });
    let status = 0;
    let text = "";
    request.setEncoding("utf8");
    request.setTimeout(TIMEOUT_MS, () => {
      request.close();
      reject(new Error("Apple ne odgovara"));
    });
    request.on("response", (received) => {
      status = received[":status"] ?? 0;
    });
    request.on("data", (chunk: string) => (text += chunk));
    request.on("error", reject);
    request.on("end", () => {
      let reason = "";
      try {
        reason = text ? String(JSON.parse(text).reason ?? "") : "";
      } catch {
        // Odgovor bez objašnjenja; status je dovoljan
      }
      if (status === 0) reject(new Error("Veza sa Apple-om je prekinuta"));
      else resolve({ status, reason });
    });
    request.end(body);
  });
}

// Telefon pripada drugom Apple-ovom serveru (Xcode / TestFlight)
function isOtherServer({ status, reason }: Response): boolean {
  return (
    (status === 400 && reason === "BadDeviceToken") ||
    (status === 403 && reason === "BadEnvironmentKeyInToken")
  );
}

function isTemporary({ status }: Response): boolean {
  return status === 429 || status >= 500;
}

// Nikad ne baca. „ok” znači da je Apple primio poruku, ne i da ju je telefon
// prikazao.
export async function sendToIphone(
  supabase: Client,
  device: ApnsDevice,
  message: PushMessage,
  badge: number | null,
): Promise<PushResult> {
  const settings = config();
  if (!settings) return { ok: false, error: "APNs ključ nije podešen" };

  const deliver = async (sandbox: boolean): Promise<Response> => {
    const session = connect(sandbox ? SANDBOX : PRODUCTION);
    try {
      return await new Promise<Response>((resolve, reject) => {
        // Greška same veze (DNS, prekid) ne stiže uvek do zahteva
        session.on("error", reject);
        session.setTimeout(TIMEOUT_MS, () =>
          reject(new Error("Apple ne odgovara")),
        );
        post(
          session,
          {
            ":path": `/3/device/${device.token}`,
            authorization: `bearer ${providerJwt(settings)}`,
            "apns-topic": settings.bundleId,
            "apns-push-type": "alert",
            "apns-priority": "10",
            "apns-expiration": String(
              Math.floor(Date.now() / 1000) + TTL_SECONDS,
            ),
            // Ista oznaka zamenjuje prethodno obaveštenje, pa ponovljeno
            // slanje ne prikazuje dva
            ...(message.tag && {
              "apns-collapse-id": message.tag.slice(0, 64),
            }),
          },
          payload(message, badge),
        ).then(resolve, reject);
      });
    } finally {
      session.destroy();
    }
  };

  const withRetry = async (sandbox: boolean): Promise<Response> => {
    const first = await deliver(sandbox).catch(() => null);
    return first && !isTemporary(first) ? first : deliver(sandbox);
  };

  try {
    let response = await withRetry(device.sandbox);
    let unknownToken = false;
    if (isOtherServer(response)) {
      const other = await withRetry(!device.sandbox);
      if (other.status === 200) {
        await supabase
          .from("apns_devices")
          .update({ sandbox: !device.sandbox })
          .eq("id", device.id);
      }
      unknownToken =
        response.reason === "BadDeviceToken" &&
        other.reason === "BadDeviceToken";
      // Ako ključ ne važi za jedan od servera, to je prava greška, a ne
      // „nepoznat telefon” sa drugog
      if (other.reason !== "BadDeviceToken") response = other;
    }

    if (response.status === 200) {
      console.info(`[apns] iPhone ${device.id}: primljeno`);
      return { ok: true };
    }

    // Aplikacija je obrisana sa telefona ili je dobio novu adresu, koju
    // prijavljuje pri sledećem otvaranju
    if (response.status === 410 || unknownToken) {
      await supabase.from("apns_devices").delete().eq("id", device.id);
    }
    const reason = `${response.status} ${response.reason}`.trim();
    console.error(`[apns] iPhone ${device.id}: ${reason}`);
    return { ok: false, error: reason };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "nepoznata greška";
    console.error(`[apns] iPhone ${device.id}: ${reason}`);
    return { ok: false, error: reason };
  }
}
