"use server";

import {
  checkProjectRole,
  hasContactAccess,
  type CurrentUser,
} from "@/lib/dal";
import type { TaskRow } from "@/lib/database.types";
import { formatIsoDay } from "@/lib/dates";
import { notify } from "@/lib/notifications";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { cleanText, isId } from "@/lib/validate";
import { revalidatePath } from "next/cache";

const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";
const MAX_YEARS_AHEAD = 5;

export type TaskInput = {
  title: string;
  notes: string;
  // "2026-12-31"
  dueDate: string;
  contactId: number | null;
  // Kome se dodeljuje; korisnik može samo sebi
  userId: number;
};

function isManager(user: CurrentUser): boolean {
  return user.role === "admin" || user.role === "editor";
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return false;
  if (date.toISOString().slice(0, 10) !== value) return false;
  const year = date.getUTCFullYear();
  const now = new Date().getUTCFullYear();
  return year >= now - 1 && year <= now + MAX_YEARS_AHEAD;
}

function revalidateTasks(contactId: number | null) {
  revalidatePath("/zadaci");
  if (contactId) revalidatePath(`/contacts/${contactId}`);
}

type Parsed =
  | {
      ok: true;
      row: Pick<
        TaskRow,
        "title" | "notes" | "due_date" | "contact_id" | "user_id"
      >;
    }
  | { ok: false; error: string };

async function parseTask(
  me: CurrentUser,
  projectId: number,
  input: TaskInput,
): Promise<Parsed> {
  const title = cleanText(input.title, 200);
  if (!title) return { ok: false, error: "Upiši šta treba uraditi." };
  if (typeof input.dueDate !== "string" || !validDate(input.dueDate)) {
    return { ok: false, error: "Izaberi ispravan datum." };
  }
  if (!isId(input.userId)) return { ok: false, error: "Izaberi osobu." };

  if (input.userId !== me.id) {
    if (!isManager(me)) return { ok: false, error: NO_PERMISSION };
    const { data: assignee } = await createClient()
      .from("users")
      .select("role")
      .eq("id", input.userId)
      .maybeSingle();
    if (!assignee?.role) {
      return { ok: false, error: "Ta osoba nema pristup aplikaciji." };
    }
  }

  if (input.contactId !== null) {
    if (!isId(input.contactId)) {
      return { ok: false, error: "Nepoznat kontakt." };
    }
    if (!(await hasContactAccess(me, input.contactId, projectId))) {
      return { ok: false, error: NO_PERMISSION };
    }
  }

  return {
    ok: true,
    row: {
      title,
      notes: cleanText(input.notes, 2000),
      due_date: input.dueDate,
      contact_id: input.contactId,
      user_id: input.userId,
    },
  };
}

async function notifyAssignee(
  me: CurrentUser,
  taskId: number,
  row: { title: string; due_date: string; user_id: number },
) {
  if (row.user_id === me.id) return;
  await notify(createClient(), [row.user_id], {
    kind: "task",
    title: `Novi zadatak: ${row.title}`,
    body: `Rok ${formatIsoDay(row.due_date)} · dodelio/la ${me.fullName ?? me.email}`,
    href: "/zadaci",
    dedupeKey: `task:${taskId}:${row.user_id}`,
  });
}

export async function createTask(input: TaskInput): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor", "user");
  if (!ctx.ok) return ctx;
  const parsed = await parseTask(ctx.user, ctx.project.id, input);
  if (!parsed.ok) return parsed;

  const { data, error } = await createClient()
    .from("tasks")
    .insert({
      ...parsed.row,
      project_id: ctx.project.id,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();
  if (error || !data)
    return { ok: false, error: "Zadatak nije sačuvan. Probaj ponovo." };

  await notifyAssignee(ctx.user, data.id, parsed.row);
  revalidateTasks(parsed.row.contact_id);
  return {
    ok: true,
    message: `Zadatak je dodat za ${formatIsoDay(parsed.row.due_date)}`,
  };
}

type TaskAccess =
  | {
      ok: true;
      me: CurrentUser;
      projectId: number;
      task: Pick<TaskRow, "id" | "user_id" | "contact_id">;
    }
  | { ok: false; error: string };

// Zadatak menja onaj kome je dodeljen, onaj ko ga je napravio, admin i urednik
async function taskAccess(id: number): Promise<TaskAccess> {
  const ctx = await checkProjectRole("admin", "editor", "user");
  if (!ctx.ok) return ctx;
  if (!isId(id)) return { ok: false, error: "Nepoznat zadatak." };

  const { data: task } = await createClient()
    .from("tasks")
    .select("id, user_id, contact_id, created_by")
    .eq("id", id)
    .eq("project_id", ctx.project.id)
    .maybeSingle();
  if (!task) return { ok: false, error: "Zadatak više ne postoji." };
  if (
    !isManager(ctx.user) &&
    task.user_id !== ctx.user.id &&
    task.created_by !== ctx.user.id
  ) {
    return { ok: false, error: NO_PERMISSION };
  }
  return { ok: true, me: ctx.user, projectId: ctx.project.id, task };
}

export async function updateTask(
  id: number,
  input: TaskInput,
): Promise<ActionResult> {
  const access = await taskAccess(id);
  if (!access.ok) return access;

  // Korisnik sme da izmeni i zadatak koji je dodeljen drugome, ako ga je sam
  // napravio — ali ne i da ga prebaci na treću osobu
  const parsed = await parseTask(access.me, access.projectId, input);
  if (!parsed.ok) return parsed;

  const { error } = await createClient()
    .from("tasks")
    .update(parsed.row)
    .eq("id", id);
  if (error)
    return { ok: false, error: "Zadatak nije sačuvan. Probaj ponovo." };

  if (parsed.row.user_id !== access.task.user_id) {
    await notifyAssignee(access.me, id, parsed.row);
  }
  revalidateTasks(access.task.contact_id);
  if (parsed.row.contact_id !== access.task.contact_id) {
    revalidateTasks(parsed.row.contact_id);
  }
  return { ok: true, message: "Zadatak je sačuvan." };
}

export async function setTaskDone(
  id: number,
  done: boolean,
): Promise<ActionResult> {
  const access = await taskAccess(id);
  if (!access.ok) return access;

  const { error } = await createClient()
    .from("tasks")
    .update({ done_at: done ? new Date().toISOString() : null })
    .eq("id", id);
  if (error) return { ok: false, error: "Izmena nije uspela. Probaj ponovo." };

  revalidateTasks(access.task.contact_id);
  return {
    ok: true,
    message: done ? "Zadatak je završen." : "Zadatak je ponovo otvoren.",
  };
}

export async function deleteTask(id: number): Promise<ActionResult> {
  const access = await taskAccess(id);
  if (!access.ok) return access;

  const { error } = await createClient().from("tasks").delete().eq("id", id);
  if (error)
    return { ok: false, error: "Brisanje nije uspelo. Probaj ponovo." };

  revalidateTasks(access.task.contact_id);
  return { ok: true, message: "Zadatak je obrisan." };
}

export async function setDailyDigest(enabled: boolean): Promise<ActionResult> {
  const ctx = await checkProjectRole("admin", "editor", "user");
  if (!ctx.ok) return ctx;

  const { error } = await createClient()
    .from("users")
    .update({ daily_digest: enabled === true })
    .eq("id", ctx.user.id);
  if (error) return { ok: false, error: "Izmena nije uspela. Probaj ponovo." };

  revalidatePath("/zadaci");
  return {
    ok: true,
    message: enabled
      ? "Dnevni pregled je uključen. Stiže ujutru, samo kad ima nečega za taj dan."
      : "Dnevni pregled je isključen.",
  };
}
