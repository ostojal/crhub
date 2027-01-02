import "server-only";

import { getUsersSummary } from "@/lib/analytics";
import { NOT_NOTE_FILTER } from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";

// Brojke za početnu administratora
export async function loadAdminDashboard(projectId: number) {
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

  return { tiles, rows };
}
