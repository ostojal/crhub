"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Bez otvorene poruke: "j" otvara prvu poruku u listi
export function InboxShortcuts({ firstHref }: { firstHref: string | null }) {
  const router = useRouter();

  useEffect(() => {
    if (!firstHref) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      if (event.key === "j") {
        event.preventDefault();
        router.push(firstHref);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [firstHref, router]);

  if (!firstHref) return null;
  return (
    <p className="hidden text-xs md:block">
      Pritisni <kbd className="font-mono">j</kbd> za prvu poruku.
    </p>
  );
}
