"use client";

import { useEffect } from "react";

export const UNSAVED_TEXT =
  "Imaš nesačuvane izmene. Ako odeš sa strane, biće izgubljene.";

// Navigation API (Chrome, Edge, noviji Safari i Firefox); TypeScript ga još
// nema u svim verzijama biblioteke
type NavigateEventLike = Event & { navigationType?: string };

let dirtyCount = 0;

// Osvežavanje u pozadini (components/refresh-button.tsx) se preskače dok neko
// ima započet tekst
export function hasUnsavedChanges(): boolean {
  return dirtyCount > 0;
}

// Pita pre gubitka nesačuvanih izmena: osvežavanje i zatvaranje taba, klik na
// link u aplikaciji i dugme "nazad". Zatvaranje dijaloga čuva onaj ko ga
// otvara (vidi DiscardDialog).
export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    dirtyCount += 1;
    // Link je već potvrđen; ne pitaj i drugi put za isto
    let allowed = false;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (allowed) return;
      event.preventDefault();
    };

    // Hvata se pre Next-ovog <Link>, koji bi odmah prešao na drugu stranu
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (!/^https?:$/.test(url.protocol)) return;
      // Skok na deo iste strane ne gubi ništa
      if (
        url.hash &&
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        return;
      }
      if (window.confirm(UNSAVED_TEXT)) {
        allowed = true;
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };

    const onNavigate = (event: NavigateEventLike) => {
      if (allowed || event.navigationType !== "traverse") return;
      if (!event.cancelable) return;
      if (!window.confirm(UNSAVED_TEXT)) event.preventDefault();
    };

    const navigation = (window as { navigation?: EventTarget }).navigation;
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("click", onClick, true);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      dirtyCount -= 1;
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("click", onClick, true);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [dirty]);
}
