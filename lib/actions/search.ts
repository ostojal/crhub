"use server";

import { applyFilter, createSearchFilter } from "@/lib/create-search-filter";
import { checkRole } from "@/lib/dal";
import { getActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { escapeLike } from "@/lib/validate";

export type QuickSearchResult = {
  contacts: {
    id: number;
    name: string;
    detail: string | null;
  }[];
  campaigns: { id: number; name: string }[];
};

const EMPTY: QuickSearchResult = { contacts: [], campaigns: [] };
const CONTACT_LIMIT = 8;

// Brza pretraga (Ctrl+K): kontakti po imenu, firmi, mejlu ili telefonu i
// kampanje po nazivu. Korisnik vidi samo kontakte koji su mu dodeljeni.
export async function quickSearch(query: string): Promise<QuickSearchResult> {
  const me = await checkRole("admin", "editor", "user");
  if (!me) return EMPTY;
  const term = typeof query === "string" ? query.trim().slice(0, 100) : "";
  if (term.length < 2) return EMPTY;

  const project = await getActiveProject();
  if (!project) return EMPTY;

  const filter = createSearchFilter(term);
  if (!filter) return EMPTY;

  const supabase = createClient();
  const isManager = me.role === "admin" || me.role === "editor";

  const contactsQuery = isManager
    ? applyFilter(
        supabase
          .from("contacts")
          .select("id, first_name, last_name, company, email")
          .is("deleted_at", null),
        filter,
      )
        .order("first_name", { ascending: true })
        .limit(CONTACT_LIMIT)
    : applyFilter(
        supabase
          .from("contacts")
          .select(
            "id, first_name, last_name, company, email, assignments!inner(user_id, project_id)",
          )
          .eq("assignments.user_id", me.id)
          .eq("assignments.project_id", project.id)
          .is("deleted_at", null),
        filter,
      )
        .order("first_name", { ascending: true })
        .limit(CONTACT_LIMIT);

  const [{ data: contacts }, { data: campaigns }] = await Promise.all([
    contactsQuery,
    isManager
      ? supabase
          .from("campaigns")
          .select("id, name")
          .eq("project_id", project.id)
          .ilike("name", `%${escapeLike(term)}%`)
          .order("created_at", { ascending: false })
          .limit(5)
      : Promise.resolve({ data: [] as { id: number; name: string }[] }),
  ]);

  return {
    contacts: (contacts ?? []).map((c) => ({
      id: c.id,
      name:
        [c.first_name, c.last_name].filter(Boolean).join(" ") ||
        c.email ||
        "Bez imena",
      detail: [c.company, c.email].filter(Boolean).join(" · ") || null,
    })),
    campaigns: campaigns ?? [],
  };
}
