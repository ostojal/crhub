import { loadMyContacts } from "@/lib/screens/my-contacts";
import { PageRefresh } from "@/components/page-refresh";
import { MyContactsView } from "@/components/my-contacts/my-contacts-view";
import { requireRole } from "@/lib/dal";
import { requireActiveProject } from "@/lib/projects";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Moji kontakti" };

export default async function MyContactsPage() {
  const me = await requireRole("user");
  const project = await requireActiveProject();
  const { contacts, tags } = await loadMyContacts(me.id, project);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="mb-1 text-xl font-semibold text-foreground">
            Moji kontakti
          </h1>
          <p className="text-sm text-foreground/60">
            Kontakti koji su ti dodeljeni na projektu {project.name}. Klikni na
            ime za detalje i istoriju, ili odmah pošalji mejl.
          </p>
        </div>
        <PageRefresh />
      </div>

      <MyContactsView contacts={contacts} tags={tags} />
    </div>
  );
}
