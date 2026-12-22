import { STAGE_LABELS } from "@/lib/companies/stages";
import type { PartnershipStage } from "@/lib/database.types";
import { cn } from "@/lib/utils";

const STYLES: Record<PartnershipStage, string> = {
  potential:
    "border-slate-500/25 bg-slate-500/10 text-slate-600 dark:text-slate-300",
  contacted:
    "border-green-600/30 bg-green-500/10 text-green-700 dark:text-green-400",
  negotiation:
    "border-amber-600/30 bg-amber-500/15 text-amber-700 dark:text-amber-400",
  won: "border-emerald-600/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  lost: "border-red-600/30 bg-red-500/10 text-red-700 dark:text-red-400",
};

export function StageBadge({
  stage,
  className,
}: {
  stage: PartnershipStage;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        STYLES[stage],
        className,
      )}
    >
      {STAGE_LABELS[stage]}
    </span>
  );
}
