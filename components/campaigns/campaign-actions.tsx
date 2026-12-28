"use client";

import { useProgress } from "@/lib/progress";
import { LaunchDialog } from "@/components/campaigns/launch-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  deleteCampaign,
  duplicateCampaign,
  setCampaignStatus,
} from "@/lib/actions/campaigns";
import type { CampaignStatus } from "@/lib/database.types";
import {
  CopyIcon,
  EllipsisIcon,
  PauseIcon,
  PlayIcon,
  Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

export function CampaignActions({
  id,
  status,
}: {
  id: number;
  status: CampaignStatus;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);
  const [launching, setLaunching] = useState(false);

  const changeStatus = (next: "active" | "paused") => {
    startTransition(async () => {
      const result = await setCampaignStatus(id, next);
      if (result.ok) {
        toast.success(result.message);
        setLaunching(false);
        router.refresh();
      } else {
        toast.error(result.error, { duration: 10_000 });
      }
    });
  };

  const handleDuplicate = () => {
    startTransition(async () => {
      const result = await duplicateCampaign(id);
      if (result.ok) {
        toast.success("Kampanja je kopirana (bez leadova).");
        router.push(`/kampanje/${result.id}?tab=sekvenca`);
      } else {
        toast.error(result.error);
      }
    });
  };

  const handleDelete = () => {
    if (
      !window.confirm(
        "Obrisati kampanju? Leadovi i niz se brišu, a poslati mejlovi ostaju u istoriji kontakata.",
      )
    ) {
      return;
    }
    startTransition(async () => {
      const result = await deleteCampaign(id);
      if (result.ok) {
        toast.success(result.message);
        router.push("/kampanje");
      } else {
        toast.error(result.error);
      }
    });
  };

  return (
    <div className="flex items-center gap-2">
      {status === "active" ? (
        <Button
          variant="outline"
          disabled={isPending}
          onClick={() => changeStatus("paused")}
        >
          {isPending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <PauseIcon data-icon="inline-start" />
          )}
          Pauziraj
        </Button>
      ) : (
        <Button disabled={isPending} onClick={() => setLaunching(true)}>
          <PlayIcon data-icon="inline-start" />
          {status === "draft" ? "Pokreni kampanju" : "Nastavi"}
        </Button>
      )}

      {launching && (
        <LaunchDialog
          campaignId={id}
          isResume={status !== "draft"}
          isLaunching={isPending}
          onLaunch={() => changeStatus("active")}
          onClose={() => setLaunching(false)}
        />
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Još akcija">
            <EllipsisIcon className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={handleDuplicate} disabled={isPending}>
            <CopyIcon />
            Dupliraj
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={handleDelete}
            disabled={isPending || status === "active"}
            variant="destructive"
          >
            <Trash2Icon />
            Obriši
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
