"use client";

import { Spinner } from "@/components/ui/spinner";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  type ContactInput,
  createContact,
  updateContact,
} from "@/lib/actions/contacts";
import { NO_CATEGORY_LABEL, type ContactCategory } from "@/lib/constants";
import {
  fullSalutation,
  vocativeOf,
  type Gender,
} from "@/lib/email/salutation";
import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

export type ContactEditable = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  mobile_phone: string | null;
  city: string | null;
  category: string | null;
  notes: string | null;
  gender?: string | null;
  vocative?: string | null;
};

const NO_CATEGORY = "none";
const AUTO_GENDER = "auto";

const FIELDS: {
  name: keyof ContactInput;
  label: string;
  required?: boolean;
  type?: string;
}[] = [
  { name: "first_name", label: "Ime", required: true },
  { name: "last_name", label: "Prezime", required: true },
  { name: "company", label: "Kompanija" },
  { name: "job_title", label: "Pozicija" },
  { name: "email", label: "Email", type: "email" },
  { name: "phone", label: "Telefon" },
  { name: "mobile_phone", label: "Mobilni telefon" },
  { name: "city", label: "Grad" },
];

// Renderuje se uslovno (kad je otvoren); contact=null znači novi kontakt
export function ContactFormDialog({
  contact,
  categories,
  onClose,
}: {
  contact: ContactEditable | null;
  categories: ContactCategory[];
  onClose: () => void;
}) {
  const [category, setCategory] = useState(contact?.category || NO_CATEGORY);
  const [firstName, setFirstName] = useState(contact?.first_name ?? "");
  const [gender, setGender] = useState(
    contact?.gender === "m" || contact?.gender === "f"
      ? contact.gender
      : AUTO_GENDER,
  );
  const [vocative, setVocative] = useState(contact?.vocative ?? "");

  // Kako će kontakt biti oslovljen u mejlu ({{oslovljavanje}})
  const preview = fullSalutation({
    first_name: firstName.trim() || null,
    gender: gender === AUTO_GENDER ? null : gender,
    vocative,
  });
  const autoVocative = vocativeOf(
    firstName,
    gender === AUTO_GENDER ? null : (gender as Gender),
  );
  const [isPending, startTransition] = useTransition();
  const isEdit = contact !== null;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    const input = Object.fromEntries(
      FIELDS.map((field) => [
        field.name,
        String(formData.get(field.name) ?? ""),
      ]),
    ) as unknown as ContactInput;
    input.notes = String(formData.get("notes") ?? "");
    input.category = category === NO_CATEGORY ? "" : category;
    input.gender = gender === AUTO_GENDER ? "" : gender;
    input.vocative = vocative;

    startTransition(async () => {
      const result = isEdit
        ? await updateContact(contact.id, input)
        : await createContact(input);

      if (result.ok) {
        toast.success(result.message);
        onClose();
      } else {
        toast.error(result.error);
      }
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Izmeni kontakt" : "Novi kontakt"}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Izmene su odmah vidljive svima koji imaju pristup kontaktu."
              : "Popuni podatke o novom kontaktu."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map((field) => (
              <div key={field.name} className="space-y-2">
                <Label htmlFor={`contact-${field.name}`}>
                  {field.label}
                  {field.required && " *"}
                </Label>
                <Input
                  id={`contact-${field.name}`}
                  name={field.name}
                  type={field.type ?? "text"}
                  required={field.required}
                  defaultValue={contact?.[field.name] ?? ""}
                  autoComplete="off"
                  onChange={
                    field.name === "first_name"
                      ? (e) => setFirstName(e.target.value)
                      : undefined
                  }
                />
              </div>
            ))}
          </div>

          <fieldset className="space-y-3 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">
              Oslovljavanje u mejlovima
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="contact-gender">Pol</Label>
                <Select value={gender} onValueChange={setGender}>
                  <SelectTrigger id="contact-gender" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO_GENDER}>
                      Automatski po imenu
                    </SelectItem>
                    <SelectItem value="m">Muški</SelectItem>
                    <SelectItem value="f">Ženski</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="contact-vocative">Ime u vokativu</Label>
                <Input
                  id="contact-vocative"
                  value={vocative}
                  onChange={(e) => setVocative(e.target.value)}
                  placeholder={autoVocative || "npr. Predraže"}
                  maxLength={100}
                  autoComplete="off"
                />
              </div>
            </div>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              U mejlu: <strong className="text-foreground">{preview},</strong>{" "}
              <span className="text-xs">
                (prazno polje = automatski; upiši samo ako je pogrešno)
              </span>
            </p>
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor="contact-category">Kategorija partnera</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="contact-category" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_CATEGORY}>{NO_CATEGORY_LABEL}</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Nova kategorija se dodaje u{" "}
              <Link href="/admin/kategorije" className="underline">
                Podešavanja → Kategorije
              </Link>
              .
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="contact-notes">Beleške</Label>
            <Textarea
              id="contact-notes"
              name="notes"
              rows={3}
              defaultValue={contact?.notes ?? ""}
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Otkaži
              </Button>
            </DialogClose>
            <Button type="submit" disabled={isPending}>
              {isPending && <Spinner data-icon="inline-start" />}
              {isPending
                ? "Čuvanje..."
                : isEdit
                  ? "Sačuvaj izmene"
                  : "Dodaj kontakt"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
