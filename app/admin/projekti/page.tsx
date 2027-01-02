import { loadProjectList } from "@/lib/screens/admin";
import { ProjectsSection } from "@/components/admin/projects-section";
import { requireRole } from "@/lib/dal";

export default async function AdminProjectsPage() {
  await requireRole("admin");

  const { projects: rows, active } = await loadProjectList();

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">Projekti</h1>
      <p className="mb-6 text-sm text-foreground/60">
        Svaki projekat ima svoje dodele, statuse, istoriju kontaktiranja i
        mejlove. Projekat na kom se radi bira se u zaglavlju.
      </p>

      {rows.length === 0 ? (
        <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">
          Nema nijednog projekta — pokreni db/projects.sql u Supabase SQL
          editoru.
        </p>
      ) : (
        <ProjectsSection projects={rows} activeSlug={active?.slug ?? null} />
      )}
    </div>
  );
}
