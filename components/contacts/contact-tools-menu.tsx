"use client";

import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { exportContactsCsv } from "@/lib/actions/contact-tools";
import {
  ChevronDownIcon,
  DownloadIcon,
  MailCheckIcon,
  MailXIcon,
  UploadIcon,
} from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { DeleteByEmailDialog } from "./delete-by-email-dialog";
import { MxCheckDialog } from "./mx-check-dialog";
import { downloadTextFile } from "./tool-helpers";

// Alati nad svim kontaktima (samo admin): uvoz, izvoz, provera domena i
// brisanje po mejl adresama
export function ContactToolsMenu({ onImport }: { onImport: () => void }) {
  const [dialog, setDialog] = useState<"mx" | "delete" | null>(null);
  const [isExporting, startExport] = useTransition();

  const handleExport = () => {
    startExport(async () => {
      const result = await exportContactsCsv();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      downloadTextFile(result.csv, result.fileName);
      toast.success(`Izvezeno kontakata: ${result.count}.`);
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" disabled={isExporting}>
            {isExporting && <Spinner data-icon="inline-start" />}
            {isExporting ? "Izvoz…" : "Alati"}
            <ChevronDownIcon data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-max">
          <DropdownMenuItem onSelect={onImport}>
            <UploadIcon />
            Uvezi CSV
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleExport}>
            <DownloadIcon />
            Izvezi sve kontakte (CSV)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDialog("mx")}>
            <MailCheckIcon />
            Proveri mejl domene (MX)
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => setDialog("delete")}
          >
            <MailXIcon />
            Obriši po mejl adresama
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {dialog === "mx" && <MxCheckDialog onClose={() => setDialog(null)} />}
      {dialog === "delete" && (
        <DeleteByEmailDialog onClose={() => setDialog(null)} />
      )}
    </>
  );
}
