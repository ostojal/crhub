"use client";

import { useProgress } from "@/lib/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
  addBlocklistEntries,
  removeBlocklistEntry,
} from "@/lib/actions/accounts";
import { formatDate } from "@/lib/dates";
import { XIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

const REASON_LABELS: Record<string, string> = {
  manual: "Ručno",
  unsubscribe: "Odjava",
  bounce: "Neisporučivo",
};

export function BlocklistSection({
  entries,
  total,
}: {
  entries: { id: number; value: string; reason: string; created_at: string }[];
  total: number;
}) {
  const [text, setText] = useState("");
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);

  const handleAdd = () => {
    startTransition(async () => {
      const result = await addBlocklistEntries(text);
      if (result.ok) {
        toast.success(result.message);
        setText("");
      } else {
        toast.error(result.error);
      }
    });
  };

  const handleRemove = (id: number) => {
    startTransition(async () => {
      const result = await removeBlocklistEntry(id);
      if (result.ok) toast.success(result.message);
      else toast.error(result.error);
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lista blokiranih ({total})</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Adrese i domeni kojima nijedna kampanja ne šalje, a pre ručnog slanja
          aplikacija traži potvrdu. Ovde automatski završavaju odjavljeni i
          neisporučive adrese. Domen (npr. konkurent.rs) blokira sve adrese na
          njemu.
        </p>

        <div className="space-y-2">
          <Textarea
            aria-label="Adrese i domeni za blokiranje"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="ime@firma.rs, drugi@firma.rs, konkurent.rs"
            rows={3}
          />
          <Button onClick={handleAdd} disabled={isPending || !text.trim()}>
            Dodaj na listu
          </Button>
        </div>

        {entries.length > 0 && (
          <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
              >
                <span className="min-w-0 break-all">{entry.value}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <Badge variant="secondary">
                    {REASON_LABELS[entry.reason] ?? entry.reason}
                  </Badge>
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    {formatDate(entry.created_at)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Ukloni ${entry.value}`}
                    disabled={isPending}
                    onClick={() => handleRemove(entry.id)}
                  >
                    <XIcon className="size-4" />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
