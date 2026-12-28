"use client";

import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { restoreDeletedContacts } from "@/lib/actions/contacts";
import { RotateCcwIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

export function DeletedBanner({
  contactId,
  text,
}: {
  contactId: number;
  text: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <div
      role="status"
      className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm"
    >
      <p className="flex items-center gap-2">
        <Trash2Icon className="size-4 shrink-0 text-destructive" aria-hidden />
        {text}
      </p>
      <Button
        size="sm"
        disabled={isPending}
        onClick={() =>
          startTransition(async () => {
            const result = await restoreDeletedContacts([contactId]);
            if (result.ok) {
              toast.success(result.message);
              router.refresh();
            } else {
              toast.error(result.error);
            }
          })
        }
      >
        {isPending ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <RotateCcwIcon data-icon="inline-start" />
        )}
        {isPending ? "Vraćanje…" : "Vrati kontakt"}
      </Button>
    </div>
  );
}
