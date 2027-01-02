"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { MAX_STEPS, MAX_VARIANTS } from "@/lib/campaigns/constants";
import { FileTextIcon, PencilIcon, SaveIcon } from "lucide-react";
import Link from "next/link";

export type TemplateName = { id: number; name: string; subject: string };

// Šabloni iz podešavanja, pri ruci dok se piše korak
export function TemplateMenu({
  templates,
  canEdit,
  canSave,
  isLoading,
  onPick,
  onSave,
}: {
  templates: TemplateName[];
  canEdit: boolean;
  // Prazan korak nema šta da se sačuva
  canSave: boolean;
  isLoading: boolean;
  onPick: (id: number) => void;
  onSave: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" disabled={isLoading}>
          {isLoading ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <FileTextIcon data-icon="inline-start" />
          )}
          Šabloni
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-80">
        <DropdownMenuLabel>Ubaci u ovaj korak</DropdownMenuLabel>
        {templates.length === 0 && (
          <DropdownMenuItem disabled>Još nema šablona</DropdownMenuItem>
        )}
        <div className="max-h-72 overflow-y-auto">
          {templates.map((template) => (
            <DropdownMenuItem
              key={template.id}
              onSelect={() => onPick(template.id)}
            >
              <span className="min-w-0">
                <span className="block truncate">{template.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {template.subject}
                </span>
              </span>
            </DropdownMenuItem>
          ))}
        </div>
        {canEdit && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={!canSave} onSelect={onSave}>
              <SaveIcon />
              Sačuvaj korak kao šablon…
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/admin/mejlovi">
                <PencilIcon />
                Uredi šablone
              </Link>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export type Placement =
  | { kind: "new" }
  | { kind: "variant"; step: number }
  | { kind: "replace"; step: number };

// Šablon izabran na strani Mejl šabloni: gde ide u nizu koji već ima tekst
export function PlacementDialog({
  name,
  steps,
  onPick,
  onClose,
}: {
  name: string;
  steps: { title: string; variants: number }[];
  onPick: (placement: Placement) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Gde ide šablon „{name}”?</DialogTitle>
          <DialogDescription>
            Izmena važi tek kad sačuvaš niz, pa možeš prvo da je pregledaš.
          </DialogDescription>
        </DialogHeader>
        <Button
          variant="outline"
          disabled={steps.length >= MAX_STEPS}
          onClick={() => onPick({ kind: "new" })}
        >
          Novi follow up na kraju niza
        </Button>
        <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
          {steps.map((step, index) => (
            <li key={index} className="space-y-2 p-3">
              <p className="truncate text-sm">
                <span className="font-medium">Korak {index + 1}</span>{" "}
                <span className="text-muted-foreground">{step.title}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={step.variants >= MAX_VARIANTS}
                  onClick={() => onPick({ kind: "variant", step: index })}
                >
                  Dodaj kao A/B varijantu
                </Button>
                {/* Kod više varijanti ne zna se koju, pa se menja u koraku */}
                {step.variants === 1 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onPick({ kind: "replace", step: index })}
                  >
                    Zameni tekst
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
