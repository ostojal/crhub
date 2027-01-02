import "server-only";

import { looksLikeHtml, textToHtml } from "@/lib/email/html";
import { createClient } from "@/lib/supabase/server";

// Šabloni iz podešavanja, za niz mejlova u kampanji. Spisak nema tekst:
// šablon može da nosi slike, pa se ceo učitava tek kad ga neko izabere.
export async function loadTemplateList(projectId: number) {
  const { data } = await createClient()
    .from("email_templates")
    .select("id, name, subject")
    .eq("project_id", projectId)
    .order("name");
  return data ?? [];
}

export async function findTemplate(projectId: number, id: number) {
  const { data } = await createClient()
    .from("email_templates")
    .select("id, name, subject, body")
    .eq("project_id", projectId)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  // Stariji šabloni su čist tekst
  const body = looksLikeHtml(data.body) ? data.body : textToHtml(data.body);
  return { ...data, body };
}
