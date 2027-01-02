"use client";

import { useNotifications } from "@/components/notifications/notifications-provider";
import { isBusy } from "@/components/refresh-button";
import { markNotificationsRead } from "@/lib/actions/notifications";
import { setActiveProject } from "@/lib/actions/projects";
import { registerIphone, testPush } from "@/lib/actions/push";
import { quickSearch } from "@/lib/actions/search";
import type { NavLink } from "@/lib/nav";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

// Strana kojoj se vratimo posle ovoliko vremena učitava se ponovo u pozadini
const STALE_MS = 5_000;

export type IosShell = {
  user: { name: string; email: string; image: string | null; role: string };
  projects: { slug: string; name: string }[];
  activeProject: string | null;
  links: NavLink[];
};

type NativeWindow = Window & {
  webkit?: {
    messageHandlers?: {
      crhub?: { postMessage: (message: unknown) => void };
    };
  };
  crhubApp?: Record<string, unknown>;
};

function post(message: Record<string, unknown>) {
  (window as NativeWindow).webkit?.messageHandlers?.crhub?.postMessage(message);
}

// Veza sa aplikacijom za iPhone (ios/CRHub/WebViewController.swift). Zaglavlje,
// donju traku, pretragu i obaveštenja ona crta sama, a podatke i izmene
// dobija odavde, istim putem i sa istim pravima kao strana.
export function IosBridge({
  shell,
  signOut,
}: {
  shell: IosShell;
  signOut: () => Promise<void>;
}) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { data, load } = useNotifications();

  // Metode se prijavljuju jednom, a uvek rade sa najnovijim vrednostima
  const latest = useRef({ router, setTheme, load, signOut });
  useEffect(() => {
    latest.current = { router, setTheme, load, signOut };
  });

  const shellJson = JSON.stringify(shell);
  useEffect(() => {
    post({ type: "shell", theme: theme ?? "system", ...JSON.parse(shellJson) });
  }, [shellJson, theme]);

  useEffect(() => {
    if (data) post({ type: "notifications", ...data, push: null });
  }, [data]);

  useEffect(() => {
    (window as NativeWindow).crhubApp = {
      navigate: (href: string) => latest.current.router.push(href),
      replace: (href: string) => latest.current.router.replace(href),
      refresh: async () => {
        latest.current.router.refresh();
        await latest.current.load();
      },
      reloadNotifications: () => latest.current.load(),
      search: (term: string) => quickSearch(term),
      setProject: (slug: string) => setActiveProject(slug),
      setTheme: (value: string) => latest.current.setTheme(value),
      markRead: async (id: number | null) => {
        await markNotificationsRead(id ? [id] : undefined);
        await latest.current.load();
      },
      registerDevice: (token: string) => registerIphone(token),
      testPush: () => testPush(),
      signOut: () => latest.current.signOut(),
    };
    post({ type: "ready" });
  }, []);

  // Svaka stavka donje trake je zasebna strana koja čeka u pozadini, pa bi
  // posle povratka prikazivala staro. Strane sa dugmetom „Osveži” to rade same.
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState !== "visible") {
        hiddenAt = Date.now();
        return;
      }
      if (!hiddenAt || Date.now() - hiddenAt < STALE_MS) return;
      if (isBusy() || document.querySelector("[data-auto-refresh]")) return;
      latest.current.router.refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  return null;
}
