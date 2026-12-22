"use client";

import { Button } from "@/components/ui/button";
import {
  type ContactEditable,
  ContactFormDialog,
} from "@/components/contacts/contact-form-dialog";
import { EditStatusDialog } from "@/components/contacts/edit-status-dialog";
import type { ContactCategory } from "@/lib/constants";
import { PencilIcon, TagIcon } from "lucide-react";
import { useState } from "react";

export function ContactAdminActions({
  contact,
  contactName,
  currentStatus,
  currentTag,
  canEditContact,
  categories,
}: {
  contact: ContactEditable;
  categories: ContactCategory[];
  contactName: string;
  currentStatus: string | null;
  currentTag: string | null;
  // Same podatke kontakta menja samo admin; status menja i urednik
  canEditContact: boolean;
}) {
  const [dialog, setDialog] = useState<"edit" | "status" | null>(null);

  return (
    <>
      <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:flex-1">
        {canEditContact && (
          <Button variant="outline" onClick={() => setDialog("edit")}>
            <PencilIcon data-icon="inline-start" />
            Izmeni podatke
          </Button>
        )}
        <Button variant="outline" onClick={() => setDialog("status")}>
          <TagIcon data-icon="inline-start" />
          Izmeni status
        </Button>
      </div>

      {dialog === "edit" && canEditContact && (
        <ContactFormDialog
          contact={contact}
          categories={categories}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog === "status" && (
        <EditStatusDialog
          contacts={[{ id: contact.id, name: contactName }]}
          currentStatus={currentStatus}
          currentTag={currentTag}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
