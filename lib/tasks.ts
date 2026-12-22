import "server-only";

import type { Database } from "@/lib/database.types";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { SupabaseClient } from "@supabase/supabase-js";

type Client = SupabaseClient<Database>;

export type TaskItem = {
  id: number;
  title: string;
  notes: string | null;
  // "2026-12-31"
  dueDate: string;
  doneAt: string | null;
  contactId: number | null;
  contactName: string | null;
  company: string | null;
  userId: number;
  userName: string;
  createdBy: number | null;
};

const TASK_SELECT =
  "id, title, notes, due_date, done_at, contact_id, user_id, created_by, contacts(first_name, last_name, company, deleted_at), users!tasks_user_id_fkey(full_name, email)";
const MAX_TASKS = 2000;
// Završeni zadaci se prikazuju samo skorašnji
const DONE_LIMIT = 50;

type TaskFilter = {
  projectId: number;
  // Izostavljeno = ceo tim
  userId?: number;
  contactId?: number;
};

type Row = {
  id: number;
  title: string;
  notes: string | null;
  due_date: string;
  done_at: string | null;
  contact_id: number | null;
  user_id: number;
  created_by: number | null;
  contacts: {
    first_name: string | null;
    last_name: string | null;
    company: string | null;
    deleted_at: string | null;
  } | null;
  users: { full_name: string | null; email: string | null } | null;
};

function toItems(rows: Row[]): TaskItem[] {
  return (
    rows
      // Zadatak za kontakt iz korpe čeka da se kontakt vrati
      .filter((row) => !row.contacts?.deleted_at)
      .map((row) => ({
        id: row.id,
        title: row.title,
        notes: row.notes,
        dueDate: row.due_date,
        doneAt: row.done_at,
        contactId: row.contact_id,
        contactName: row.contact_id
          ? [row.contacts?.first_name, row.contacts?.last_name]
              .filter(Boolean)
              .join(" ") ||
            row.contacts?.company ||
            "Kontakt"
          : null,
        company: row.contacts?.company ?? null,
        userId: row.user_id,
        userName:
          row.users?.full_name ||
          row.users?.email ||
          `Korisnik #${row.user_id}`,
        createdBy: row.created_by,
      }))
  );
}

export async function loadTasks(
  supabase: Client,
  filter: TaskFilter,
): Promise<{ open: TaskItem[]; done: TaskItem[] }> {
  const base = () => {
    let query = supabase
      .from("tasks")
      .select(TASK_SELECT)
      .eq("project_id", filter.projectId);
    if (filter.userId !== undefined) query = query.eq("user_id", filter.userId);
    if (filter.contactId !== undefined) {
      query = query.eq("contact_id", filter.contactId);
    }
    return query;
  };

  const [open, { data: done, error }] = await Promise.all([
    fetchAll(
      (from, to) =>
        base()
          .is("done_at", null)
          .order("due_date", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      MAX_TASKS,
    ),
    base()
      .not("done_at", "is", null)
      .order("done_at", { ascending: false })
      .limit(DONE_LIMIT),
  ]);
  if (error) throw new Error(error.message);

  return { open: toItems(open), done: toItems(done ?? []) };
}
