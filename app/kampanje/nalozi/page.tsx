import { loadEmailAccounts } from "@/lib/screens/accounts";
import { AccountsSection } from "@/components/campaigns/accounts-section";
import { BlocklistSection } from "@/components/campaigns/blocklist-section";
import { CampaignsNav } from "@/components/campaigns/campaigns-nav";
import { requireRole } from "@/lib/dal";
import { Suspense } from "react";

export default async function AccountsPage() {
  const me = await requireRole("admin", "editor");
  const data = await loadEmailAccounts().catch((error: Error) => error);
  if (data instanceof Error) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
        <p className="text-sm text-red-500">
          Greška pri učitavanju naloga: {data.message}. Proveri da je pokrenut
          db/campaigns.sql.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">
        Email nalozi
      </h1>
      <p className="mb-4 text-sm text-foreground/60">
        Nalozi sa kojih kampanje šalju mejlove. Kampanja rotira sve izabrane
        naloge i poštuje dnevni limit i razmak između mejlova svakog naloga.
        Nalozi su zajednički za sve projekte.
      </p>

      <CampaignsNav active="accounts" role={me.role} />

      <div className="space-y-6">
        <Suspense fallback={null}>
          <AccountsSection
            accounts={data.accounts}
            canManage={me.role === "admin"}
          />
        </Suspense>
        <BlocklistSection entries={data.blocklist} total={data.blockedTotal} />
      </div>
    </div>
  );
}
