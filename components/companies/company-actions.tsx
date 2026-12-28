"use client";

import { Spinner } from "@/components/ui/spinner";
import {
  CompanyPicker,
  type PickedCompany,
} from "@/components/companies/company-picker";
import {
  PartnershipDialog,
  type Partnership,
} from "@/components/companies/partnership-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { mergeCompanies, updateCompany } from "@/lib/actions/companies";
import { HandshakeIcon, MergeIcon, PencilIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

type Company = {
  id: number;
  name: string;
  website: string | null;
  city: string | null;
  notes: string | null;
};

export function CompanyActions({
  projectId,
  company,
  partnership,
  isAdmin,
}: {
  projectId: number;
  company: Company;
  partnership: Partnership | null;
  isAdmin: boolean;
}) {
  const [dialog, setDialog] = useState<"edit" | "stage" | "merge" | null>(null);
  const close = () => setDialog(null);

  return (
    <>
      <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:flex-1">
        <Button onClick={() => setDialog("stage")}>
          <HandshakeIcon data-icon="inline-start" />
          {partnership ? "Partnerstvo" : "Dodaj na tablu"}
        </Button>
        <Button variant="outline" onClick={() => setDialog("edit")}>
          <PencilIcon data-icon="inline-start" />
          Izmeni firmu
        </Button>
        {isAdmin && (
          <Button variant="outline" onClick={() => setDialog("merge")}>
            <MergeIcon data-icon="inline-start" />
            Spoji
          </Button>
        )}
      </div>

      {dialog === "stage" && (
        <PartnershipDialog
          projectId={projectId}
          company={company}
          partnership={partnership}
          onClose={close}
        />
      )}
      {dialog === "edit" && (
        <EditCompanyDialog
          company={company}
          canRename={isAdmin}
          onClose={close}
        />
      )}
      {dialog === "merge" && (
        <MergeCompanyDialog company={company} onClose={close} />
      )}
    </>
  );
}

function EditCompanyDialog({
  company,
  canRename,
  onClose,
}: {
  company: Company;
  canRename: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    name: company.name,
    website: company.website ?? "",
    city: company.city ?? "",
    notes: company.notes ?? "",
  });
  const [isPending, startTransition] = useTransition();
  const field = (key: keyof typeof form) => ({
    id: `company-${key}`,
    value: form[key],
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => setForm((current) => ({ ...current, [key]: event.target.value })),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Izmeni firmu</DialogTitle>
          <DialogDescription>
            {canRename
              ? "Novi naziv se upisuje i na sve kontakte ove firme."
              : "Naziv firme menja administrator."}
          </DialogDescription>
        </DialogHeader>
        <form
          id="company-form"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const result = await updateCompany(company.id, form);
              if (!result.ok) {
                toast.error(result.error);
                return;
              }
              toast.success(result.message);
              onClose();
              // Adresa strane sadrži naziv
              if (result.name && result.name !== company.name) {
                router.replace(`/firme/${encodeURIComponent(result.name)}`);
              } else {
                router.refresh();
              }
            });
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="company-name">Naziv</Label>
            <Input
              {...field("name")}
              maxLength={200}
              required
              disabled={!canRename}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="company-website">Sajt</Label>
              <Input
                {...field("website")}
                inputMode="url"
                placeholder="www.firma.rs"
                maxLength={300}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="company-city">Grad</Label>
              <Input {...field("city")} maxLength={100} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="company-notes">Beleška o firmi</Label>
            <Textarea {...field("notes")} maxLength={5000} rows={4} />
          </div>
        </form>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Otkaži
            </Button>
          </DialogClose>
          <Button type="submit" form="company-form" disabled={isPending}>
            {isPending && <Spinner data-icon="inline-start" />}
            {isPending ? "Čuvanje…" : "Sačuvaj"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Za firme koje strana Duplikati ne prepozna ("NIS" i "Naftna industrija")
function MergeCompanyDialog({
  company,
  onClose,
}: {
  company: Company;
  onClose: () => void;
}) {
  const router = useRouter();
  const [other, setOther] = useState<PickedCompany | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Spoji drugu firmu u ovu</DialogTitle>
          <DialogDescription>
            Ostaje naziv „{company.name}”. Kontakti i partnerstva druge firme
            prelaze na nju.
          </DialogDescription>
        </DialogHeader>
        {other ? (
          <div className="space-y-2 text-sm">
            <p>
              Firma <strong className="break-words">{other.name}</strong> (
              {other.detail}) nestaje, a njeni kontakti dobijaju naziv{" "}
              <strong className="break-words">{company.name}</strong>. Ovo ne
              može da se vrati.
            </p>
            <Button
              type="button"
              variant="link"
              className="px-0"
              onClick={() => setOther(null)}
            >
              Izaberi drugu
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="merge-company">Koja firma je duplikat</Label>
            <CompanyPicker
              id="merge-company"
              exclude={company.id}
              onPick={setOther}
            />
          </div>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Otkaži
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={!other || isPending}
            onClick={() =>
              other &&
              startTransition(async () => {
                const result = await mergeCompanies(company.id, [other.id]);
                if (result.ok) {
                  toast.success(result.message);
                  onClose();
                  router.refresh();
                } else {
                  toast.error(result.error);
                }
              })
            }
          >
            {isPending && <Spinner data-icon="inline-start" />}
            {isPending ? "Spajanje…" : "Spoji"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
