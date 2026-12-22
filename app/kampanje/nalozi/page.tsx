import {
  AccountsSection,
  type AccountItem,
} from "@/components/campaigns/accounts-section";
import { BlocklistSection } from "@/components/campaigns/blocklist-section";
import { CampaignsNav } from "@/components/campaigns/campaigns-nav";
import { canReadInbox, effectiveDailyLimit } from "@/lib/campaigns/accounts";
import {
  maxIntervalOf,
  RAMP_START,
  RAMP_STEP,
} from "@/lib/campaigns/constants";
import { startOfZonedDay } from "@/lib/campaigns/time";
import { requireRole } from "@/lib/dal";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { Suspense } from "react";

export default async function AccountsPage() {
  const me = await requireRole("admin", "editor");
  const supabase = createClient();

  const dayStart = startOfZonedDay(new Date(), "Europe/Belgrade").toISOString();

  const [{ data: accounts, error }, sentToday, blocklist, blockCount] =
    await Promise.all([
      supabase
        .from("email_accounts")
        .select("*")
        .order("created_at", { ascending: true }),
      fetchAll((from, to) =>
        supabase
          .from("emails")
          .select("account_id")
          .not("account_id", "is", null)
          .in("status", ["sent", "sending"])
          .gte("created_at", dayStart)
          .order("id")
          .range(from, to),
      ),
      supabase
        .from("email_blocklist")
        .select("id, value, reason, created_at")
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("email_blocklist")
        .select("id", { count: "exact", head: true }),
    ]);

  if (error) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
        <p className="text-sm text-red-500">
          Greška pri učitavanju naloga: {error.message}. Proveri da je pokrenut
          db/campaigns.sql.
        </p>
      </div>
    );
  }

  const counts = new Map<number, number>();
  for (const row of sentToday) {
    if (row.account_id !== null) {
      counts.set(row.account_id, (counts.get(row.account_id) ?? 0) + 1);
    }
  }

  // Tajne (lozinke, tokeni) ne idu u pretraživač
  const items: AccountItem[] = (accounts ?? []).map((account) => ({
    id: account.id,
    email: account.email,
    fromName: account.from_name,
    provider: account.provider,
    status: account.status,
    lastError: account.last_error,
    dailyLimit: account.daily_limit,
    effectiveLimit: effectiveDailyLimit(account),
    minIntervalMinutes: account.min_interval_minutes,
    maxIntervalMinutes: maxIntervalOf(account),
    rampUp: account.ramp_up,
    rampStart: account.ramp_start ?? RAMP_START,
    rampStep: account.ramp_step ?? RAMP_STEP,
    signature: account.signature,
    sentToday: counts.get(account.id) ?? 0,
    canRead: canReadInbox(account),
    lastSyncOkAt: account.last_sync_ok_at,
    pausedUntil:
      account.rate_limited_until &&
      new Date(account.rate_limited_until) > new Date()
        ? account.rate_limited_until
        : null,
    lastSyncError: account.last_sync_error,
    smtp:
      account.provider === "smtp"
        ? {
            host: account.smtp_host ?? "",
            port: account.smtp_port ?? 465,
            secure: account.smtp_secure ?? true,
            user: account.smtp_user ?? "",
            imapHost: account.imap_host ?? "",
            imapPort: account.imap_port ?? 993,
            imapSecure: account.imap_secure ?? true,
            imapUser: account.imap_user ?? "",
          }
        : null,
  }));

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

      <CampaignsNav active="accounts" />

      <div className="space-y-6">
        <Suspense fallback={null}>
          <AccountsSection accounts={items} canManage={me.role === "admin"} />
        </Suspense>
        <BlocklistSection
          entries={blocklist.data ?? []}
          total={blockCount.count ?? 0}
        />
      </div>
    </div>
  );
}
