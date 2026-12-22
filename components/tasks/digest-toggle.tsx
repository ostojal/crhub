"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { setDailyDigest } from "@/lib/actions/tasks";
import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";

export function DigestToggle({
  enabled,
  email,
}: {
  enabled: boolean;
  email: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [value, setValue] = useOptimistic(enabled);

  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm">
      <Checkbox
        className="mt-0.5"
        checked={value}
        disabled={isPending}
        onCheckedChange={(checked) =>
          startTransition(async () => {
            setValue(checked === true);
            const result = await setDailyDigest(checked === true);
            if (result.ok) toast.success(result.message);
            else toast.error(result.error);
          })
        }
      />
      <span className="min-w-0">
        <span className="block font-medium">Dnevni pregled mejlom</span>
        <span className="block break-words text-muted-foreground">
          Svako jutro posle 7 h na {email}: zadaci za taj dan i oni koji kasne,
          kontakti za follow up i poziv, i nepročitani odgovori. Ne stiže kad
          nema ničega.
        </span>
      </span>
    </label>
  );
}
