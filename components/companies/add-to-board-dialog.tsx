"use client";

import {
  CompanyPicker,
  type PickedCompany,
} from "@/components/companies/company-picker";
import { PartnershipDialog } from "@/components/companies/partnership-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useState } from "react";

// Prvo izbor firme, pa faza i vrednost
export function AddToBoardDialog({
  projectId,
  onClose,
}: {
  projectId: number;
  onClose: () => void;
}) {
  const [company, setCompany] = useState<PickedCompany | null>(null);

  if (company) {
    return (
      <PartnershipDialog
        projectId={projectId}
        company={company}
        partnership={null}
        onClose={onClose}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dodaj firmu na tablu</DialogTitle>
          <DialogDescription>
            Nude se firme koje imaju bar jedan kontakt. Nova firma nastaje sama
            kad je upišeš na kontakt.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="board-company">Firma</Label>
          <CompanyPicker id="board-company" skipOnBoard onPick={setCompany} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
