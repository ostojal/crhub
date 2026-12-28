"use client";

import type { NotificationsPayload } from "@/lib/types";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

const POLL_MS = 60_000;
const REFRESH_EVENT = "crhub:notifications";

type Value = {
  data: NotificationsPayload | null;
  setData: React.Dispatch<React.SetStateAction<NotificationsPayload | null>>;
  load: () => Promise<void>;
};

const NotificationsContext = createContext<Value | null>(null);

export function useNotifications(): Value {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error("Nedostaje NotificationsProvider.");
  return value;
}

// Za delove van zaglavlja koji menjaju brojače (npr. čitanje poruke u Inboxu).
// Ko je sveže stanje već preuzeo, prosleđuje ga da se server ne pita ponovo.
export function refreshNotifications(payload?: NotificationsPayload) {
  window.dispatchEvent(new CustomEvent(REFRESH_EVENT, { detail: payload }));
}

// Jedan izvor za zvonce u zaglavlju i brojač na donjoj traci, da se server ne
// pita dvaput
export function NotificationsProvider({
  projectSlug,
  children,
}: {
  // Brojač Inboxa važi za aktivan projekat, pa se posle promene čita ponovo
  projectSlug: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [data, setData] = useState<NotificationsPayload | null>(null);

  const load = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      if (response.ok) setData((await response.json()) as NotificationsPayload);
    } catch {
      // Bez mreže ostaje poslednje poznato stanje; sledeći krug pokušava opet
    }
  }, []);

  useEffect(() => {
    const onRefresh = (event: Event) => {
      const payload = (event as CustomEvent<NotificationsPayload | null>)
        .detail;
      if (payload) setData(payload);
      else void load();
    };
    // Prvi poziv ide posle iscrtavanja stranice, da je ne usporava
    const first = window.setTimeout(load, 300);
    const timer = window.setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener(REFRESH_EVENT, onRefresh);
    };
  }, [load, pathname, projectSlug]);

  const value = useMemo(() => ({ data, setData, load }), [data, load]);
  return <NotificationsContext value={value}>{children}</NotificationsContext>;
}
