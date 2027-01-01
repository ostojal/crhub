"use client";

import { ContactLink } from "@/components/contact-link";
import { useProgress } from "@/lib/progress";
import {
  CopyIcon,
  EditIcon,
  ExternalLinkIcon,
  InfoIcon,
  MailIcon,
  MoreHorizontal,
  NotebookIcon,
  NotebookPenIcon,
  PhoneCallIcon,
  PhoneOutgoingIcon,
  SendIcon,
  Trash2Icon,
  UserRoundMinus,
  UserRoundPlusIcon,
  VoicemailIcon,
} from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { unassignContact } from "@/lib/actions/assignments";
import { deleteContact, getContactDeleteImpact } from "@/lib/actions/contacts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { contactName, type ContactRow, isAssigned } from "./columns";
import { NotesDialog } from "./notes-dialog";

export type ContactActionHandlers = {
  onAssign: (contact: ContactRow) => void;
  onCompose: (contact: ContactRow) => void;
  onEdit: (contact: ContactRow) => void;
  onEditStatus: (contact: ContactRow) => void;
  onLog: (contact: ContactRow) => void;
  onDeleted: (contact: ContactRow) => void;
};

export function ContactActions({
  contact,
  viewer,
  handlers,
}: {
  contact: ContactRow;
  viewer: "admin" | "editor";
  handlers: ContactActionHandlers;
}) {
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);
  const isAdmin = viewer === "admin";

  const handleUnassign = () => {
    startTransition(async () => {
      const result = await unassignContact(contact.id);

      if (result.ok) {
        toast.success(result.message);
      } else {
        toast.error(result.error);
      }
    });
  };

  const handleDelete = () => {
    startTransition(async () => {
      const result = await deleteContact(contact.id);

      if (result.ok) {
        toast.success(result.message);
        handlers.onDeleted(contact);
      } else {
        toast.error(result.error);
      }
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          disabled={isPending}
          aria-label={`Meni za kontakt ${contactName(contact)}`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end">
        {/* Pregled i rad sa kontaktom idu i uredniku; izmena samog kontakta
            (podaci, beleška, brisanje) ostaje adminu */}
        <DropdownMenuItem asChild>
          <ContactLink contactId={contact.id}>
            <ExternalLinkIcon />
            Detalji
          </ContactLink>
        </DropdownMenuItem>

        <DropdownMenuItem
          disabled={!contact.email}
          onSelect={() => handlers.onCompose(contact)}
        >
          <SendIcon />
          Kontaktiraj (mejl)
        </DropdownMenuItem>

        <DropdownMenuItem onSelect={() => handlers.onLog(contact)}>
          <PhoneOutgoingIcon />
          Evidentiraj kontaktiranje
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          onClick={() => navigator.clipboard.writeText(String(contact.id))}
        >
          <CopyIcon />
          Kopiraj id
        </DropdownMenuItem>

        {contact.email && (
          <DropdownMenuItem
            onClick={() => navigator.clipboard.writeText(contact.email!)}
          >
            <MailIcon />
            Kopiraj email
          </DropdownMenuItem>
        )}

        {contact.mobile_phone && (
          <DropdownMenuItem
            onClick={() => navigator.clipboard.writeText(contact.mobile_phone!)}
          >
            <PhoneCallIcon />
            Kopiraj mobilni telefon
          </DropdownMenuItem>
        )}

        {contact.phone && (
          <DropdownMenuItem
            onClick={() => navigator.clipboard.writeText(contact.phone!)}
          >
            <VoicemailIcon />
            Kopiraj fiksni telefon
          </DropdownMenuItem>
        )}

        {/* Uredniku se beleška nudi samo kad postoji — pisanje je adminovo */}
        {(isAdmin || contact.notes) && (
          <NotesDialog contact={contact} canEdit={isAdmin}>
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
              }}
            >
              <NotebookIcon />
              {contact.notes ? "Prikaži belešku" : "Dodaj belešku"}
            </DropdownMenuItem>
          </NotesDialog>
        )}

        <DropdownMenuSeparator />

        {isAdmin && (
          <DropdownMenuItem onSelect={() => handlers.onEdit(contact)}>
            <EditIcon />
            Izmeni podatke
          </DropdownMenuItem>
        )}

        <DropdownMenuItem onSelect={() => handlers.onEditStatus(contact)}>
          <InfoIcon />
          Promeni status
        </DropdownMenuItem>

        {isAdmin && (
          <NotesDialog contact={contact} defaultEditing>
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
              }}
            >
              <NotebookPenIcon />
              Izmeni belešku
            </DropdownMenuItem>
          </NotesDialog>
        )}

        <DropdownMenuItem onSelect={() => handlers.onAssign(contact)}>
          <UserRoundPlusIcon />
          Dodeli pristup
        </DropdownMenuItem>

        {isAssigned(contact) && (
          <DropdownMenuItem onSelect={handleUnassign}>
            <UserRoundMinus />
            Ukloni pristup
          </DropdownMenuItem>
        )}

        {isAdmin && (
          <>
            <DropdownMenuSeparator />

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={(e) => {
                    e.preventDefault();
                  }}
                >
                  <Trash2Icon />
                  Obriši
                </DropdownMenuItem>
              </AlertDialogTrigger>

              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Prebaciti kontakt {contactName(contact)} u korpu?
                  </AlertDialogTitle>

                  <AlertDialogDescription>
                    Kontakt nestaje iz lista i pretrage na svim projektima.
                    Administrator može da ga vrati iz korpe (Podešavanja →
                    Korpa), zajedno sa istorijom.
                  </AlertDialogDescription>
                </AlertDialogHeader>

                <DeleteImpactNote contactId={contact.id} />

                <AlertDialogFooter>
                  <AlertDialogCancel>Odustani</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={handleDelete}
                    disabled={isPending}
                  >
                    Prebaci u korpu
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Učitava se tek kad se dijalog otvori (mount sadržaja) i upozorava na ono što
// se vraćanjem iz korpe ne vraća samo od sebe
function DeleteImpactNote({ contactId }: { contactId: number }) {
  const [impact, setImpact] = useState<{
    interactions: number;
    assigned: boolean;
    scheduled: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getContactDeleteImpact(contactId).then((result) => {
      if (!cancelled && result.ok) setImpact(result);
    });

    return () => {
      cancelled = true;
    };
  }, [contactId]);

  if (!impact) return null;
  const notes = [
    impact.scheduled > 0 && `otkazuju se zakazani mejlovi: ${impact.scheduled}`,
    impact.assigned && "nestaje iz liste korisnika kome je dodeljen",
    impact.interactions > 0 &&
      `čuva se istorija kontaktiranja: ${impact.interactions}`,
  ].filter(Boolean);
  if (notes.length === 0) return null;

  return (
    <p className="text-sm text-amber-700 dark:text-amber-500">
      Uz to: {notes.join("; ")}.
    </p>
  );
}
