"use server";

import { ROLES, type Role } from "@/lib/constants";
import { logAudit } from "@/lib/audit";
import { checkRole } from "@/lib/dal";
import { cancelScheduledForUser } from "@/lib/email/send";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { escapeLike, isId, isOneOf, normalizeEmail } from "@/lib/validate";
import { revalidatePath } from "next/cache";

const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";

export async function addUser(
  rawEmail: string,
  role: Role,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  const email = normalizeEmail(rawEmail);
  if (!email) return { ok: false, error: "Email adresa nije ispravna." };
  if (!isOneOf(role, ROLES)) return { ok: false, error: "Nepoznata uloga." };

  const supabase = createClient();

  const { data: existing } = await supabase
    .from("users")
    .select("id")
    .ilike("email", escapeLike(email))
    .limit(1)
    .maybeSingle();

  if (existing) {
    return { ok: false, error: "Korisnik sa ovim emailom već postoji." };
  }

  const { error } = await supabase.from("users").insert({ email, role });
  if (error) return { ok: false, error: "Greška pri dodavanju korisnika." };

  revalidatePath("/admin/users");
  return { ok: true, message: `Korisnik ${email} je dodat.` };
}

export async function updateUserRole(
  userId: number,
  role: Role | null,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (!isId(userId)) return { ok: false, error: "Nepoznat korisnik." };
  if (role !== null && !isOneOf(role, ROLES)) {
    return { ok: false, error: "Nepoznata uloga." };
  }
  if (userId === me.id) {
    return { ok: false, error: "Ne možeš menjati sopstvenu ulogu." };
  }

  const supabase = createClient();

  const { data: target } = await supabase
    .from("users")
    .select("role, email")
    .eq("id", userId)
    .maybeSingle();
  if (!target) return { ok: false, error: "Korisnik ne postoji." };

  if (role !== "admin" && target.role === "admin") {
    const { count } = await supabase
      .from("users")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin");

    if ((count ?? 0) <= 1) {
      return {
        ok: false,
        error: "Ne možeš ukloniti poslednjeg administratora.",
      };
    }
  }

  const { error } = await supabase
    .from("users")
    .update({ role })
    .eq("id", userId);

  if (error) return { ok: false, error: "Greška pri izmeni uloge." };

  await logAudit(supabase, {
    action: "user.role",
    actor: me.email,
    subject: target.email,
    details: { from: target.role || null, to: role },
  });

  // Bez uloge nema ni slanja: sve što je zakazao se otkazuje odmah
  const cancelled =
    role === null
      ? await cancelScheduledForUser(
          supabase,
          userId,
          "Pošiljaocu je ukinut pristup aplikaciji.",
          me.email,
        )
      : 0;

  revalidatePath("/admin/users");
  revalidatePath("/mejlovi");
  if (role !== null) return { ok: true, message: "Uloga je izmenjena." };
  return {
    ok: true,
    message:
      cancelled > 0
        ? `Pristup je ukinut. Otkazano zakazanih mejlova: ${cancelled}.`
        : "Pristup je ukinut.",
  };
}

export async function deleteUser(userId: number): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (!isId(userId)) return { ok: false, error: "Nepoznat korisnik." };
  if (userId === me.id) {
    return { ok: false, error: "Ne možeš obrisati sopstveni nalog." };
  }

  const supabase = createClient();

  // Sve što bi zaustavilo brisanje se proverava pre prve izmene, da brisanje
  // ne stane na pola (dodele obrisane, a korisnik ostao)
  const [{ data: target }, ...history] = await Promise.all([
    supabase.from("users").select("email, role").eq("id", userId).maybeSingle(),
    supabase
      .from("interactions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
    supabase
      .from("emails")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("done_at", null),
  ]);
  if (!target) return { ok: false, error: "Korisnik ne postoji." };
  if (history.some((result) => result.error)) {
    return { ok: false, error: "Greška pri proveri korisnika." };
  }
  if (history.some((result) => (result.count ?? 0) > 0)) {
    return {
      ok: false,
      error:
        "Korisnik ima kontaktiranja, mejlove ili otvorene zadatke. Umesto brisanja mu ukini pristup.",
    };
  }

  const { data: assignments, error: assignmentsError } = await supabase
    .from("assignments")
    .delete()
    .eq("user_id", userId)
    .select("project_id, contact_id, user_id, assigned_by, assigned_at");

  if (assignmentsError) {
    return { ok: false, error: "Greška pri brisanju dodela korisnika." };
  }

  const { error } = await supabase.from("users").delete().eq("id", userId);
  if (error) {
    // Vrati dodele, da neuspelo brisanje ne ostavi trag
    if (assignments?.length) {
      await supabase.from("assignments").insert(assignments);
    }
    return { ok: false, error: "Greška pri brisanju korisnika." };
  }
  await logAudit(supabase, {
    action: "user.delete",
    actor: me.email,
    subject: target.email,
  });

  revalidatePath("/admin/users");
  revalidatePath("/contacts");
  return { ok: true, message: "Korisnik je obrisan." };
}
