"use client";

import { useEffect, useSyncExternalStore } from "react";

// Traka na vrhu ekrana (components/progress-bar.tsx) vidi se dok traje bar
// jedan posao: prelazak na drugu stranu, učitavanje njenog sadržaja ili akcija
// koja sama nema gde da prikaže da radi.

let active = 0;
const listeners = new Set<() => void>();

function change(by: number) {
  active += by;
  for (const listener of listeners) listener();
}

// Prijavljuje posao; vraća funkciju kojom se odjavljuje kad se završi
export function beginProgress(): () => void {
  change(1);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    change(-1);
  };
}

export function useProgress(pending: boolean) {
  useEffect(() => (pending ? beginProgress() : undefined), [pending]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useIsLoading(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => active > 0,
    () => false,
  );
}

// Prelazak čiji kraj ne može da se primeti (npr. preusmerenje nazad na istu
// stranu) ne sme da ostavi traku zauvek
const NAVIGATION_LIMIT_MS = 20_000;

let currentPage: string | null = null;
let endNavigation: (() => void) | null = null;

function finishNavigation() {
  endNavigation?.();
  endNavigation = null;
}

export function pageKey(pathname: string, search: string): string {
  // Kroz URLSearchParams, da isti upit uvek bude isto zapisan
  return `${pathname}?${new URLSearchParams(search)}`;
}

// Zove ga instrumentation-client.ts na početku svakog prelaska
export function navigationStarted(url: string) {
  finishNavigation();
  const target = new URL(url, window.location.href);
  if (pageKey(target.pathname, target.search) === currentPage) return;

  const end = beginProgress();
  const timer = setTimeout(finishNavigation, NAVIGATION_LIMIT_MS);
  endNavigation = () => {
    clearTimeout(timer);
    end();
  };
}

// Nova strana je na ekranu (ili njen loading.tsx, koji dalje sam drži traku)
export function navigationFinished(page: string) {
  currentPage = page;
  finishNavigation();
}
