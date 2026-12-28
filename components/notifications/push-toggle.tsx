"use client";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { disablePush, enablePush, testPush } from "@/lib/actions/push";
import type { ActionResult } from "@/lib/types";
import { BellOffIcon, BellRingIcon, SendIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

function toBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

const isSupported = () =>
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

// iPad se predstavlja kao Mac, ali ima ekran na dodir
const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

async function subscribe(publicKey: string): Promise<ActionResult> {
  // Mora da bude prvo: Safari pitanje prikazuje samo neposredno posle dodira
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      error:
        "Obaveštenja su blokirana. Dozvoli ih za CR HUB u podešavanjima uređaja.",
    };
  }

  await navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
  const registration = await navigator.serviceWorker.ready;
  // Stara prijava može da bude vezana za drugi ključ
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: toBytes(publicKey),
  });

  const { endpoint, keys } = subscription.toJSON();
  return enablePush({
    endpoint: endpoint ?? "",
    p256dh: keys?.p256dh ?? "",
    auth: keys?.auth ?? "",
  });
}

async function unsubscribe(): Promise<ActionResult> {
  const result = await disablePush();
  if (result.ok) {
    const registration = await navigator.serviceWorker.getRegistration("/");
    await (await registration?.pushManager.getSubscription())?.unsubscribe();
  }
  return result;
}

// Prikazuje se samo u otvorenom meniju zvonca, dakle uvek u pretraživaču
export function PushToggle({
  publicKey,
  enabled,
  onChange,
}: {
  publicKey: string;
  enabled: boolean;
  onChange: () => void;
}) {
  const [isPending, setIsPending] = useState(false);

  if (!isSupported()) {
    // Safari na iPhone-u push nudi tek kad je aplikacija na početnom ekranu
    if (!isIos()) return null;
    return (
      <p className="px-2 py-2 text-xs text-muted-foreground">
        Za obaveštenja na ovom uređaju otvori sajt u Safariju, dodirni Podeli,
        pa „Dodaj na početni ekran” (Add to Home Screen), i uđi preko te
        ikonice.
      </p>
    );
  }

  const isOn = enabled && Notification.permission === "granted";

  const run = async (action: () => Promise<ActionResult>) => {
    setIsPending(true);
    try {
      const result = await action();
      // Probno slanje vraća po jedan red za svaki uređaj
      const options = { className: "whitespace-pre-line", duration: 10_000 };
      if (result.ok) toast.success(result.message, options);
      else toast.error(result.error, options);
    } catch (error) {
      console.error("[push]", error);
      toast.error("Izmena nije uspela. Probaj ponovo.");
    } finally {
      setIsPending(false);
      onChange();
    }
  };

  return (
    <>
      <DropdownMenuItem
        disabled={isPending}
        onSelect={(event) => {
          event.preventDefault();
          void run(() => (isOn ? unsubscribe() : subscribe(publicKey)));
        }}
      >
        {isOn ? <BellOffIcon /> : <BellRingIcon />}
        {isOn
          ? "Isključi obaveštenja na ovom uređaju"
          : "Uključi obaveštenja na ovom uređaju"}
      </DropdownMenuItem>
      {isOn && (
        <DropdownMenuItem
          disabled={isPending}
          onSelect={(event) => {
            event.preventDefault();
            void run(testPush);
          }}
        >
          <SendIcon />
          Pošalji probno na sve moje uređaje
        </DropdownMenuItem>
      )}
    </>
  );
}
