import { UserStatsView } from "@/components/analytics/user-stats";
import { UsersSummaryTable } from "@/components/analytics/users-summary-table";
import { Landing } from "@/components/landing";
import { PendingAccess } from "@/components/pending-access";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getUserStats, getUsersSummary } from "@/lib/analytics";
import { NOT_NOTE_FILTER, ROLE_LABELS } from "@/lib/constants";
import { getCurrentUser, getSession } from "@/lib/dal";
import { NAV_LINKS } from "@/lib/nav";
import { getActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import type { Metadata } from "next";
import Link from "next/link";

// Neprijavljen posetilac na "/" vidi javnu stranicu, pa i pretraživači smeju
// da je indeksiraju (ostatak aplikacije ostaje noindex iz layout.tsx)
export const metadata: Metadata = {
  description:
    "CR HUB je interni CRM alat za vođenje poslovnih kontakata, raspodelu posla u timu, evidenciju kontaktiranja i slanje mejlova iz aplikacije.",
  robots: { index: true, follow: true },
};

export default async function Home() {
  const session = await getSession();

  // Javna stranica: opisuje čemu aplikacija služi i kako koristi Google
  // podatke (uslov Google-ove OAuth verifikacije)
  if (!session?.user) return <Landing />;

  // Projekat ne zavisi od korisnika, pa njegov upit kreće istovremeno
  void getActiveProject();
  const user = await getCurrentUser();

  if (!user) {
    return (
      <div className="flex flex-1 items-center justify-center bg-background px-4">
        <PendingAccess email={session.user.email ?? ""} />
      </div>
    );
  }

  const links = NAV_LINKS[user.role];
  const firstName = user.fullName?.split(" ")[0];

  // Početna namerno ne baca kad projekta nema: to je jedina strana sa koje
  // administrator može da dođe do /admin/projekti i pokrene db/projects.sql
  const project = await getActiveProject();

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">
      <h1 className="text-xl font-semibold text-foreground">
        Zdravo{firstName ? `, ${firstName}` : ""}!
      </h1>
      <p className="mt-1 text-sm text-foreground/60">
        Uloga: {ROLE_LABELS[user.role]}
        {project ? ` · Projekat: ${project.name}` : ""}
      </p>

      {!project && (
        <Card className="mt-6 border-destructive/40">
          <CardHeader>
            <CardTitle>Nema aktivnog projekta</CardTitle>
            <CardDescription>
              Pokreni <code>db/projects.sql</code> u Supabase SQL editoru, ili
              vrati neki projekat iz arhive na stranici Projekti. Ostale
              stranice do tada ne mogu da se prikažu.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {links.length > 0 ? (
        <div className="mt-6 grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-3">
          {links.map((link) => (
            <Link key={link.href} href={link.href}>
              {/* Na telefonu samo nazivi, da analitika ispod ne bude daleko */}
              <Card className="h-full transition-colors hover:bg-foreground/5 max-sm:py-4">
                <CardHeader className="max-sm:px-4">
                  <CardTitle>{link.label}</CardTitle>
                  <CardDescription className="max-sm:hidden">
                    {link.description}
                  </CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <p className="mt-6 text-sm text-foreground/60">
          Trenutno nema stranica dostupnih za tvoju ulogu.
        </p>
      )}

      {project && (user.role === "user" || user.role === "editor") && (
        <UserDashboard projectId={project.id} userId={user.id} />
      )}
      {project && user.role === "admin" && (
        <AdminDashboard projectId={project.id} />
      )}
    </div>
  );
}

async function UserDashboard({
  projectId,
  userId,
}: {
  projectId: number;
  userId: number;
}) {
  const stats = await getUserStats(projectId, userId);

  return (
    <section className="mt-10">
      <h2 className="mb-4 text-lg font-semibold text-foreground">
        Moja analitika
      </h2>
      <UserStatsView stats={stats} />
    </section>
  );
}

async function AdminDashboard({ projectId }: { projectId: number }) {
  const supabase = createClient();

  const [rows, contactsRes, assignedRes, interactionsRes] = await Promise.all([
    getUsersSummary(projectId),
    // Kontakti su zajednički za sve projekte; dodele i kontaktiranja nisu
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null),
    supabase
      .from("assignments")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId),
    // Pravi count nad celom tabelom — tabela ispod prikazuje različite
    // kontakte po korisniku, pa se njihovim sabiranjem ovaj broj ne dobija.
    // Beleške nisu kontaktiranje, pa ispadaju.
    supabase
      .from("interactions")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .or(NOT_NOTE_FILTER),
  ]);

  const tiles = [
    { label: "Ukupno kontakata", value: contactsRes.count ?? 0 },
    { label: "Dodeljeno kontakata", value: assignedRes.count ?? 0 },
    // Zbir mejlova poslatih iz aplikacije i ručno evidentiranih kontaktiranja
    {
      label: "Kontaktiranja (mejlovi + ručno)",
      value: interactionsRes.count ?? 0,
    },
    { label: "Korisnika u timu", value: rows.length },
  ];

  return (
    <section className="mt-10 space-y-6">
      <h2 className="text-lg font-semibold text-foreground">Analitika</h2>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {tiles.map((tile) => (
          <Card key={tile.label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-normal text-muted-foreground">
                {tile.label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tabular-nums">
                {tile.value}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <UsersSummaryTable rows={rows} />
    </section>
  );
}
