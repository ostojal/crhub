import "server-only";

import { createClient } from "@/lib/supabase/server";
import { escapeLike } from "@/lib/validate";
import { addToBlocklist } from "./blocklist";

// Primalac se odjavio: adresa ide na listu blokiranih (ne dobija više ništa ni
// iz jedne kampanje), lead staje, a u istoriji kontakta ostaje beleška.
export async function unsubscribeByToken(
  token: string,
): Promise<{ ok: boolean; email?: string }> {
  const supabase = createClient();
  const { data: email } = await supabase
    .from("emails")
    .select("id, to_email, project_id, contact_id, user_id, campaign_lead_id")
    .eq("tracking_token", token)
    .maybeSingle();

  if (!email) return { ok: false };

  await addToBlocklist(supabase, email.to_email, "unsubscribe", email.to_email);

  // Svi leadovi sa ovom adresom, u svim kampanjama
  await supabase
    .from("campaign_leads")
    .update({ status: "unsubscribed", last_error: "Primalac se odjavio." })
    .ilike("email", escapeLike(email.to_email))
    .in("status", ["active", "paused", "completed", "error"]);

  if (email.contact_id) {
    await supabase.from("interactions").insert({
      project_id: email.project_id,
      contact_id: email.contact_id,
      user_id: email.user_id,
      type: "beleska",
      notes: "Primalac se odjavio sa mejlova kampanje.",
    });
  }

  return { ok: true, email: email.to_email };
}
