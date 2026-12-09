import type { CategoryColor, ContactCategory } from "@/lib/constants";
import { cn } from "@/lib/utils";

// Pilula kategorije kontakta. Boje su namerno van palete StatusBadge-a
// (siva/zelena/plava/žuta/crvena) da se dve vrste oznaka ne mešaju u tabeli.
// Klase su ispisane cele da bi ih Tailwind pronašao.
export const CATEGORY_STYLES: Record<CategoryColor, string> = {
  violet:
    "border-violet-600/30 bg-violet-500/10 text-violet-700 dark:text-violet-400",
  teal: "border-teal-600/30 bg-teal-500/15 text-teal-700 dark:text-teal-400",
  orange:
    "border-orange-600/30 bg-orange-500/15 text-orange-700 dark:text-orange-400",
  pink: "border-pink-600/30 bg-pink-500/10 text-pink-700 dark:text-pink-400",
  indigo:
    "border-indigo-600/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-400",
  lime: "border-lime-600/35 bg-lime-500/15 text-lime-700 dark:text-lime-400",
  cyan: "border-cyan-600/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400",
  rose: "border-rose-600/30 bg-rose-500/10 text-rose-700 dark:text-rose-400",
  yellow:
    "border-yellow-600/35 bg-yellow-500/15 text-yellow-700 dark:text-yellow-400",
  slate:
    "border-slate-500/25 bg-slate-500/10 text-slate-600 dark:text-slate-300",
};

export function CategoryBadge({
  category,
  className,
}: {
  category: Pick<ContactCategory, "label" | "color">;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap normal-case",
        CATEGORY_STYLES[category.color] ?? CATEGORY_STYLES.slate,
        className,
      )}
    >
      {category.label}
    </span>
  );
}
