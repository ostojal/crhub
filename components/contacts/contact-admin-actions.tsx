"use client";

import { Button } from "@/components/ui/button";
import {
  type ContactEditable,
  ContactFormDialog,
} from "@/components/contacts/contact-form-dialog";
import { EditStatusDialog } from "@/components/contacts/edit-status-dialog";
import type { ContactCategory, InterestTag } from "@/lib/constants";
import { PencilIcon, TagIcon } from "lucide-react";
import { useState } from "react";

export function ContactAdminActions({
  contact,
  contactName,
  currentStatus,
  currentTag,
  canEditContact,
  categories,
  tags,
}: {
  contact: ContactEditable;
  categories: ContactCategory[];
  tags: InterestTag[];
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
          tags={tags}
          // Nove oznake dodaje admin, kao i kategorije
          canCreateTag={canEditContact}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
