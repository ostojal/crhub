import { PageRefresh } from "@/components/page-refresh";
import { DigestToggle } from "@/components/tasks/digest-toggle";
import { TaskList } from "@/components/tasks/task-list";
import { requireRole } from "@/lib/dal";
import { isoDay } from "@/lib/dates";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { loadTasks } from "@/lib/tasks";
import { getTeam } from "@/lib/team";
import { cn } from "@/lib/utils";
import Link from "next/link";

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ ko?: string | string[] }>;
}) {
  const me = await requireRole("admin", "editor", "user");
  const project = await requireActiveProject();
  const isManager = me.role !== "user";
  const showTeam = isManager && (await searchParams).ko === "tim";

  const supabase = createClient();
  const [tasks, team, { data: profile }] = await Promise.all([
    loadTasks(supabase, {
      projectId: project.id,
      userId: showTeam ? undefined : me.id,
    }),
    isManager ? getTeam(supabase) : [],
    supabase.from("users").select("daily_digest").eq("id", me.id).maybeSingle(),
  ]);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="mb-1 text-xl font-semibold text-foreground">Zadaci</h1>
          <p className="text-sm text-foreground/60">
            Šta treba uraditi i do kada, na projektu {project.name}.
          </p>
        </div>
        <PageRefresh />
      </div>

      {isManager && (
        <nav className="mb-4 flex gap-1.5" aria-label="Čiji zadaci">
          {[
            { href: "/zadaci", label: "Moji", active: !showTeam },
            { href: "/zadaci?ko=tim", label: "Ceo tim", active: showTeam },
          ].map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={tab.active ? "page" : undefined}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-colors pointer-coarse:py-2",
                tab.active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      )}

      <TaskList
        open={tasks.open}
        done={tasks.done}
        today={isoDay()}
        meId={me.id}
        team={team}
        showAssignee={showTeam}
        emptyText={
          showTeam
            ? "Tim nema otvorenih zadataka na ovom projektu."
            : "Nemaš otvorenih zadataka. Dodaj ga ovde ili sa stranice kontakta."
        }
      />

      <div className="mt-8">
        <DigestToggle
          enabled={profile?.daily_digest ?? false}
          email={me.email}
        />
      </div>
    </div>
  );
}
