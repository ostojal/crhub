"use client";

import { useProgress } from "@/lib/progress";
import {
  InfoIcon,
  MegaphoneIcon,
  PhoneOutgoingIcon,
  SparklesIcon,
  TagIcon,
  Trash2Icon,
  UserRoundMinus,
  UserRoundPlusIcon,
} from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { unassignContacts } from "@/lib/actions/assignments";
import { addContactIdsToCampaign } from "@/lib/actions/campaigns";
import { deleteContacts } from "@/lib/actions/contacts";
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
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LabelPicker } from "@/components/contacts/label-picker";
import type { ContactCategory, InterestTag } from "@/lib/constants";
import Link from "next/link";
import { Button } from "../ui/button";
import { contactName, type ContactRow } from "./columns";

// Sve akcije stoje odmah u traci — bez međukoraka kroz meni, jer se traka i
// tako pojavljuje tek kad postoji izbor
export function ContactBulkActions({
  contacts,
  viewer,
  campaigns,
  categories,
  tags,
  onAssign,
  onEditStatus,
  onLog,
  onDone,
}: {
  contacts: ContactRow[];
  viewer: "admin" | "editor";
  campaigns: { id: number; name: string }[];
  categories: ContactCategory[];
  tags: InterestTag[];
  onAssign: (contacts: ContactRow[]) => void;
  onEditStatus: (contacts: ContactRow[]) => void;
  onLog: (contacts: ContactRow[]) => void;
  onDone: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);
  const isAdmin = viewer === "admin";

  const handleUnassign = () => {
    startTransition(async () => {
      const result = await unassignContacts(contacts.map((c) => c.id));

      if (result.ok) {
        toast.success(result.message);
        onDone();
      } else {
        toast.error(result.error);
      }
    });
  };

  const handleAddToCampaign = (campaignId: number) => {
    startTransition(async () => {
      const result = await addContactIdsToCampaign(
        campaignId,
        contacts.map((c) => c.id),
      );

      if (result.ok) {
        toast.success(result.message);
        onDone();
      } else {
        toast.error(result.error);
      }
    });
  };

  const handleDelete = () => {
    startTransition(async () => {
      const result = await deleteContacts(contacts.map((c) => c.id));

      if (result.ok) {
        toast.success(result.message);
        onDone();
      } else {
        toast.error(result.error);
      }
    });
  };

  // Izbor može da obuhvati i kontakte sa drugih strana, pa se pre brisanja
  // navodi ko je u njemu
  const names = contacts.slice(0, 5).map(contactName).join(", ");
  const rest = contacts.length - 5;

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={isPending}
        onClick={() => onAssign(contacts)}
      >
        <UserRoundPlusIcon data-icon="inline-start" />
        Dodeli pristup
      </Button>

      <Button
        size="sm"
        variant="outline"
        disabled={isPending}
        onClick={handleUnassign}
      >
        <UserRoundMinus data-icon="inline-start" />
        Ukloni pristup
      </Button>

      <Button
        size="sm"
        variant="outline"
        disabled={isPending}
        onClick={() => onEditStatus(contacts)}
      >
        <InfoIcon data-icon="inline-start" />
        Promeni status
      </Button>

      <LabelPicker
        kind="tag"
        contactIds={contacts.map((c) => c.id)}
        options={tags}
        canCreate={isAdmin}
        onDone={onDone}
        trigger={
          <Button size="sm" variant="outline">
            <SparklesIcon data-icon="inline-start" />
            Interesovanje
          </Button>
        }
      />

      {/* Kategorija je podatak o kontaktu, a njih menja samo admin */}
      {isAdmin && (
        <LabelPicker
          kind="category"
          contactIds={contacts.map((c) => c.id)}
          options={categories}
          canCreate
          onDone={onDone}
          trigger={
            <Button size="sm" variant="outline">
              <TagIcon data-icon="inline-start" />
              Kategorija
            </Button>
          }
        />
      )}

      <Button
        size="sm"
        variant="outline"
        disabled={isPending}
        onClick={() => onLog(contacts)}
      >
        <PhoneOutgoingIcon data-icon="inline-start" />
        Evidentiraj kontaktiranje
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" disabled={isPending}>
            <MegaphoneIcon data-icon="inline-start" />
            Dodaj u kampanju
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-w-72">
          {campaigns.length === 0 ? (
            <DropdownMenuItem asChild>
              <Link href="/kampanje">Napravi kampanju</Link>
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuLabel>Izaberi kampanju</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {campaigns.map((campaign) => (
                <DropdownMenuItem
                  key={campaign.id}
                  onSelect={() => handleAddToCampaign(campaign.id)}
                >
                  <span className="truncate">{campaign.name}</span>
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Brisanje kontakata ostaje adminu */}
      {isAdmin && (
        <>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="sm" variant="destructive" disabled={isPending}>
                <Trash2Icon data-icon="inline-start" />
                Obriši
              </Button>
            </AlertDialogTrigger>

            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Prebaciti u korpu izabrane kontakte ({contacts.length})?
                </AlertDialogTitle>

                <AlertDialogDescription>
                  {names}
                  {rest > 0 && ` i još ${rest}`}. Nestaju iz lista na svim
                  projektima, a zakazani mejlovi im se otkazuju. Mogu da se
                  vrate iz korpe (Podešavanja → Korpa).
                </AlertDialogDescription>
              </AlertDialogHeader>

              <AlertDialogFooter>
                <AlertDialogCancel>Odustani</AlertDialogCancel>
                <AlertDialogAction onClick={handleDelete} disabled={isPending}>
                  Prebaci u korpu
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </>
  );
}
