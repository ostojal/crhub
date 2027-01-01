"use client";

import { ContactLink } from "@/components/contact-link";
import { useProgress } from "@/lib/progress";
import { TaskDialog, type TeamMember } from "@/components/tasks/task-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteTask, setTaskDone } from "@/lib/actions/tasks";
import { addDaysToIso, formatDate, formatIsoDay } from "@/lib/dates";
import type { TaskItem } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import {
  EllipsisIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

type Group = {
  key: string;
  title: string;
  items: TaskItem[];
  late?: boolean;
};

function groupTasks(tasks: TaskItem[], today: string): Group[] {
  const week = addDaysToIso(today, 7);
  const groups: Group[] = [
    {
      key: "late",
      title: "Kasni",
      items: tasks.filter((t) => t.dueDate < today),
      late: true,
    },
    {
      key: "today",
      title: "Danas",
      items: tasks.filter((t) => t.dueDate === today),
    },
    {
      key: "week",
      title: "Narednih 7 dana",
      items: tasks.filter((t) => t.dueDate > today && t.dueDate <= week),
    },
    {
      key: "later",
      title: "Kasnije",
      items: tasks.filter((t) => t.dueDate > week),
    },
  ];
  return groups.filter((group) => group.items.length > 0);
}

export function TaskList({
  open,
  done,
  // Dan po beogradskom vremenu, sa servera — da se prikaz na serveru i u
  // pretraživaču poklopi i oko ponoći
  today,
  meId,
  team,
  contact,
  showAssignee = false,
  emptyText,
}: {
  open: TaskItem[];
  done: TaskItem[];
  today: string;
  meId: number;
  team: TeamMember[];
  contact?: { id: number; name: string };
  showAssignee?: boolean;
  emptyText: string;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<TaskItem | "new" | null>(null);
  const [isPending, startTransition] = useTransition();
  useProgress(isPending);

  const run = (action: () => ReturnType<typeof deleteTask>) => {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  };

  const row = (task: TaskItem, late = false) => {
    const isDone = task.doneAt !== null;
    const details = [
      isDone
        ? `Završeno ${formatDate(task.doneAt!)}`
        : `Rok ${formatIsoDay(task.dueDate)}`,
      showAssignee ? task.userName : null,
    ].filter(Boolean);

    return (
      <li key={task.id} className="flex items-start gap-3 p-3">
        <Checkbox
          className="mt-0.5"
          checked={isDone}
          disabled={isPending}
          aria-label={
            isDone
              ? `Ponovo otvori: ${task.title}`
              : `Označi kao završeno: ${task.title}`
          }
          onCheckedChange={(checked) =>
            run(() => setTaskDone(task.id, checked === true))
          }
        />
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              "text-sm font-medium break-words",
              isDone && "text-muted-foreground line-through",
            )}
          >
            {task.title}
          </p>
          {!contact && task.contactId && (
            <ContactLink
              contactId={task.contactId}
              className="text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              {[task.contactName, task.company].filter(Boolean).join(" · ")}
            </ContactLink>
          )}
          {task.notes && (
            <p className="mt-0.5 text-sm break-words whitespace-pre-wrap text-muted-foreground">
              {task.notes}
            </p>
          )}
          <p
            className={cn(
              "mt-0.5 text-xs text-muted-foreground",
              late && "font-medium text-destructive",
            )}
          >
            {details.join(" · ")}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Još akcija: ${task.title}`}
            >
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {isDone ? (
              <DropdownMenuItem
                onSelect={() => run(() => setTaskDone(task.id, false))}
              >
                <RotateCcwIcon />
                Ponovo otvori
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => setDialog(task)}>
                <PencilIcon />
                Izmeni
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                if (window.confirm(`Obrisati zadatak „${task.title}”?`)) {
                  run(() => deleteTask(task.id));
                }
              }}
            >
              <Trash2Icon />
              Obriši
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    );
  };

  const groups = groupTasks(open, today);

  return (
    <div className="space-y-5">
      <Button
        onClick={() => setDialog("new")}
        size={contact ? "sm" : "default"}
      >
        <PlusIcon data-icon="inline-start" />
        Novi zadatak
      </Button>

      {groups.length === 0 && (
        <p
          className={cn(
            "text-sm text-muted-foreground",
            !contact && "rounded-md border p-8 text-center",
          )}
        >
          {emptyText}
        </p>
      )}

      {groups.map((group) => (
        <section key={group.key} aria-label={group.title}>
          <h2
            className={cn(
              "mb-2 text-sm font-semibold",
              group.late && "text-destructive",
            )}
          >
            {group.title}{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              {group.items.length}
            </span>
          </h2>
          <ul className="divide-y rounded-md border">
            {group.items.map((task) => row(task, group.late))}
          </ul>
        </section>
      ))}

      {done.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">
            Završeno{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              {done.length}
            </span>
          </summary>
          <ul className="mt-2 divide-y rounded-md border">
            {done.map((task) => row(task))}
          </ul>
        </details>
      )}

      {dialog && (
        <TaskDialog
          key={dialog === "new" ? "new" : dialog.id}
          task={dialog === "new" ? undefined : dialog}
          contact={contact}
          meId={meId}
          team={team}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
