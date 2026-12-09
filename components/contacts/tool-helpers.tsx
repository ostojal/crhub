"use client";

import { deleteContactsChunk } from "@/lib/actions/contacts";
import { DELETE_CHUNK } from "@/lib/contacts/email-tools";

export type Progress = { done: number; total: number };

export function ProgressBar({
  progress,
  label,
}: {
  progress: Progress;
  label?: string;
}) {
  // Bez ukupnog broja (npr. dok se učitava) traka samo pulsira
  const known = progress.total > 0;
  const percent = known
    ? Math.round((progress.done / progress.total) * 100)
    : 100;
  return (
    <div className="space-y-1" aria-live="polite">
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full bg-primary transition-all ${known ? "" : "animate-pulse opacity-40"}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        {label ? `${label} ` : ""}
        {known && `${progress.done} / ${progress.total}`}
      </p>
    </div>
  );
}

// Briše kontakte u delovima; vraća koliko je obrisano pre eventualne greške
export async function deleteContactIds(
  ids: number[],
  onProgress: (progress: Progress) => void,
): Promise<{ deleted: number; error: string | null }> {
  const unique = [...new Set(ids)];
  let deleted = 0;
  onProgress({ done: 0, total: unique.length });

  for (let i = 0; i < unique.length; i += DELETE_CHUNK) {
    const chunk = unique.slice(i, i + DELETE_CHUNK);
    const result = await deleteContactsChunk(chunk);
    if (!result.ok) return { deleted, error: result.error };
    deleted += chunk.length;
    onProgress({ done: deleted, total: unique.length });
  }

  return { deleted, error: null };
}

export function downloadTextFile(
  content: string,
  fileName: string,
  type = "text/csv;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
