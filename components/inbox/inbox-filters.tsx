"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { INBOX_LABEL_LABELS, INBOX_LABELS } from "@/lib/campaigns/constants";
import type { InboxLabel } from "@/lib/database.types";
import { useRouter } from "next/navigation";

const ALL = "__all";

// Filteri po oznaci i kampanji — menjaju URL, stranica se ponovo učitava
export function InboxFilters({
  label,
  campaignId,
  campaigns,
  baseHref,
}: {
  label: InboxLabel | null;
  campaignId: number | null;
  campaigns: { id: number; name: string }[];
  baseHref: string;
}) {
  const router = useRouter();

  const go = (next: { label: string | null; c: string | null }) => {
    const url = new URL(baseHref, "http://x");
    if (next.label) url.searchParams.set("label", next.label);
    if (next.c) url.searchParams.set("c", next.c);
    router.push(`${url.pathname}${url.search}`);
  };

  return (
    <div className="grid w-full grid-cols-2 gap-2 sm:ms-auto sm:flex sm:w-auto">
      <Select
        value={label ?? ALL}
        onValueChange={(v) =>
          go({
            label: v === ALL ? null : v,
            c: campaignId ? String(campaignId) : null,
          })
        }
      >
        <SelectTrigger className="w-full sm:w-44" aria-label="Oznaka">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Sve oznake</SelectItem>
          {INBOX_LABELS.map((l) => (
            <SelectItem key={l} value={l}>
              {INBOX_LABEL_LABELS[l]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {campaigns.length > 0 && (
        <Select
          value={campaignId ? String(campaignId) : ALL}
          onValueChange={(v) => go({ label, c: v === ALL ? null : v })}
        >
          <SelectTrigger className="w-full sm:w-52" aria-label="Kampanja">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Sve kampanje</SelectItem>
            {campaigns.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}
