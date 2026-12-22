"use client";

import { AddToBoardDialog } from "@/components/companies/add-to-board-dialog";
import { PartnershipDialog } from "@/components/companies/partnership-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SearchInput } from "@/components/ui/search-input";
import {
  fillBoardFromStatuses,
  savePartnership,
} from "@/lib/actions/companies";
import type { BoardCard } from "@/lib/companies/load";
import { formatMoney, STAGE_LABELS, STAGES } from "@/lib/companies/stages";
import type { PartnershipStage } from "@/lib/database.types";
import { plural } from "@/lib/dates";
import { matchesSearch } from "@/lib/search-text";
import { cn } from "@/lib/utils";
import { ArrowRightLeftIcon, PlusIcon, WandSparklesIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useDeferredValue,
  useMemo,
  useOptimistic,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";

const PORTION = 30;

const DOT: Record<PartnershipStage, string> = {
  potential: "bg-slate-400",
  contacted: "bg-green-500",
  negotiation: "bg-amber-500",
  won: "bg-emerald-600",
  lost: "bg-red-500",
};

// Zbir po valuti; evri i dinari se ne sabiraju
function totals(cards: BoardCard[]): string | null {
  const parts = (["EUR", "RSD"] as const).flatMap((currency) => {
    const sum = cards.reduce(
      (acc, card) =>
        card.currency === currency ? acc + (card.value ?? 0) : acc,
      0,
    );
    return sum > 0 ? [formatMoney(sum, currency)] : [];
  });
  return parts.length > 0 ? parts.join(" + ") : null;
}

export function CompanyBoard({
  projectId,
  cards,
}: {
  projectId: number;
  cards: BoardCard[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [editing, setEditing] = useState<BoardCard | null>(null);
  const [adding, setAdding] = useState(false);
  // Na telefonu se vidi jedna faza odjednom
  const [mobileStage, setMobileStage] = useState<PartnershipStage>(
    () => STAGES.find((s) => cards.some((c) => c.stage === s)) ?? "potential",
  );
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<PartnershipStage | null>(null);
  const [isPending, startTransition] = useTransition();
  // Kartica se pomera odmah, a server potvrđuje u pozadini
  const [moved, move] = useOptimistic(
    cards,
    (current, next: { companyId: number; stage: PartnershipStage }) => [
      ...current
        .filter((card) => card.companyId === next.companyId)
        .map((card) => ({ ...card, stage: next.stage })),
      ...current.filter((card) => card.companyId !== next.companyId),
    ],
  );

  const columns = useMemo(() => {
    const visible = moved.filter((card) =>
      matchesSearch([card.name, card.notes], deferredSearch),
    );
    return STAGES.map((stage) => ({
      stage,
      cards: visible.filter((card) => card.stage === stage),
    }));
  }, [moved, deferredSearch]);

  const moveTo = (companyId: number, stage: PartnershipStage) => {
    const card = moved.find((c) => c.companyId === companyId);
    if (!card || card.stage === stage) return;
    startTransition(async () => {
      move({ companyId, stage });
      const result = await savePartnership(projectId, companyId, { stage });
      if (result.ok) toast.success(result.message);
      else toast.error(result.error);
      router.refresh();
    });
  };

  const fill = () =>
    startTransition(async () => {
      const result = await fillBoardFromStatuses();
      if (result.ok) toast.success(result.message);
      else toast.error(result.error);
      router.refresh();
    });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          label="Pretraga firmi na tabli"
          placeholder="Naziv firme…"
          pending={search !== deferredSearch}
          className="sm:max-w-xs"
        />
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:flex-1 sm:ml-auto">
          <Button
            variant="outline"
            onClick={fill}
            disabled={isPending}
            title="Dodaje firme čiji su kontakti već kontaktirani. Firme na tabli ne dira."
          >
            <WandSparklesIcon data-icon="inline-start" />
            Popuni iz statusa
          </Button>
          <Button onClick={() => setAdding(true)}>
            <PlusIcon data-icon="inline-start" />
            Dodaj firmu
          </Button>
        </div>
      </div>

      {cards.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <p>Tabla je prazna.</p>
          <p className="mt-1">
            „Popuni iz statusa” dodaje firme koje ste već kontaktirali, svaku u
            fazu prema statusu njenih kontakata.
          </p>
        </div>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Faze"
            className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden"
          >
            {columns.map((column) => (
              <button
                key={column.stage}
                type="button"
                role="tab"
                aria-selected={mobileStage === column.stage}
                onClick={() => setMobileStage(column.stage)}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-2 text-sm whitespace-nowrap",
                  mobileStage === column.stage
                    ? "border-primary bg-primary text-primary-foreground"
                    : "text-muted-foreground",
                )}
              >
                {STAGE_LABELS[column.stage]}{" "}
                <span className="tabular-nums">{column.cards.length}</span>
              </button>
            ))}
          </div>

          <div className="grid gap-3 lg:grid-cols-5">
            {columns.map((column) => (
              <section
                key={column.stage}
                aria-label={STAGE_LABELS[column.stage]}
                onDragOver={(event) => {
                  if (dragged === null) return;
                  event.preventDefault();
                  setOver(column.stage);
                }}
                onDragLeave={(event) => {
                  // Prelaz na karticu unutar kolone nije izlazak iz kolone
                  if (
                    !event.currentTarget.contains(event.relatedTarget as Node)
                  ) {
                    setOver(null);
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragged !== null) moveTo(dragged, column.stage);
                  setDragged(null);
                  setOver(null);
                }}
                className={cn(
                  "min-w-0 lg:block lg:rounded-xl lg:bg-muted/40 lg:p-2",
                  mobileStage !== column.stage && "hidden",
                  over === column.stage && "lg:ring-2 lg:ring-primary",
                )}
              >
                <div className="mb-2 px-1 text-sm">
                  <h2 className="flex items-center gap-2 font-medium max-lg:sr-only">
                    <span
                      className={cn("size-2 rounded-full", DOT[column.stage])}
                      aria-hidden
                    />
                    {STAGE_LABELS[column.stage]}
                    <span className="ml-auto text-muted-foreground tabular-nums">
                      {column.cards.length}
                    </span>
                  </h2>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {totals(column.cards) ?? "Bez upisane vrednosti"}
                  </p>
                </div>
                <Column
                  key={deferredSearch}
                  cards={column.cards}
                  dragged={dragged}
                  onDrag={(id) => {
                    setDragged(id);
                    if (id === null) setOver(null);
                  }}
                  onEdit={setEditing}
                  onMove={moveTo}
                />
              </section>
            ))}
          </div>
        </>
      )}

      {editing && (
        <PartnershipDialog
          key={editing.companyId}
          projectId={projectId}
          company={{ id: editing.companyId, name: editing.name }}
          partnership={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {adding && (
        <AddToBoardDialog
          projectId={projectId}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}

function Column({
  cards,
  dragged,
  onDrag,
  onEdit,
  onMove,
}: {
  cards: BoardCard[];
  dragged: number | null;
  onDrag: (companyId: number | null) => void;
  onEdit: (card: BoardCard) => void;
  onMove: (companyId: number, stage: PartnershipStage) => void;
}) {
  const [limit, setLimit] = useState(PORTION);

  if (cards.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
        Nema firmi
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {cards.slice(0, limit).map((card) => (
        <li
          key={card.companyId}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", card.name);
            onDrag(card.companyId);
          }}
          onDragEnd={() => onDrag(null)}
          className={cn(
            "rounded-lg border bg-card p-3 text-sm shadow-xs lg:cursor-grab lg:active:cursor-grabbing",
            dragged === card.companyId && "opacity-50",
          )}
        >
          <div className="flex items-start gap-1">
            <Link
              href={`/firme/${encodeURIComponent(card.name)}`}
              draggable={false}
              className="min-w-0 flex-1 font-medium break-words underline-offset-4 hover:underline"
            >
              {card.name}
            </Link>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Premesti ${card.name} u drugu fazu`}
                  title="Premesti u drugu fazu"
                >
                  <ArrowRightLeftIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Premesti u</DropdownMenuLabel>
                {STAGES.filter((stage) => stage !== card.stage).map((stage) => (
                  <DropdownMenuItem
                    key={stage}
                    onSelect={() => onMove(card.companyId, stage)}
                  >
                    {STAGE_LABELS[stage]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <button
            type="button"
            onClick={() => onEdit(card)}
            className="mt-1 w-full cursor-pointer rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label={`Izmeni partnerstvo sa ${card.name}`}
          >
            <span
              className={cn(
                "block tabular-nums",
                card.value === null
                  ? "text-muted-foreground"
                  : "text-base font-semibold",
              )}
            >
              {card.value === null
                ? "+ Upiši vrednost"
                : formatMoney(card.value, card.currency)}
            </span>
            {card.notes && (
              <span className="mt-1 line-clamp-2 block text-xs break-words text-muted-foreground">
                {card.notes}
              </span>
            )}
            <span className="mt-1 block text-xs text-muted-foreground">
              {card.contacts}{" "}
              {plural(card.contacts, "kontakt", "kontakta", "kontakata")}
            </span>
          </button>
        </li>
      ))}
      {cards.length > limit && (
        <li>
          <Button
            variant="ghost"
            size="sm"
            className="w-full"
            onClick={() => setLimit((value) => value + PORTION)}
          >
            Prikaži još ({cards.length - limit})
          </Button>
        </li>
      )}
    </ul>
  );
}
