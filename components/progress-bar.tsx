"use client";

import {
  navigationFinished,
  pageKey,
  useIsLoading,
  useProgress,
} from "@/lib/progress";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

// Tanka traka na vrhu ekrana dok se nešto učitava. Izgled i kašnjenje (da ne
// trepne kad je sve gotovo odmah) su u globals.css.
export function ProgressBar() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const loading = useIsLoading();

  useEffect(() => {
    navigationFinished(pageKey(pathname, search));
  }, [pathname, search]);

  return <div aria-hidden className="progress-bar" data-active={loading} />;
}

// Drži traku dok je na ekranu kostur strane
export function KeepProgress() {
  useProgress(true);
  return null;
}
