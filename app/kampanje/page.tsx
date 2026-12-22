import { CampaignsNav } from "@/components/campaigns/campaigns-nav";
import { NewCampaignButton } from "@/components/campaigns/new-campaign-button";
import { CampaignStatusBadge } from "@/components/campaigns/status-badges";
import { MobileCard, MobileField } from "@/components/ui/mobile-list";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireRole } from "@/lib/dal";
import { requireActiveProject } from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";

type Stats = {
  leads: number;
  replied: number;
  sent: number;
  opened: number;
  bounced: number;
};

function percent(part: number, whole: number): string {
  if (whole === 0) return "—";
  return `${Math.round((part / whole) * 1000) / 10}%`;
}

export default async function CampaignsPage() {
  await requireRole("admin", "editor");
  const project = await requireActiveProject();
  const supabase = createClient();

  const { data: campaigns, error } = await supabase
    .from("campaigns")
    .select("id, name, status, track_opens, created_at, started_at")
    .eq("project_id", project.id)
    .order("created_at", { ascending: false });

  if (error) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
        <p className="text-sm text-red-500">
          Greška pri učitavanju kampanja: {error.message}. Proveri da je
          pokrenut db/campaigns.sql.
        </p>
      </div>
    );
  }

  const stats = new Map<number, Stats>();
  await Promise.all(
    (campaigns ?? []).map(async (campaign) => {
      const count = (query: PromiseLike<{ count: number | null }>) =>
        Promise.resolve(query).then((r) => r.count ?? 0);

      const [leads, replied, sent, opened, bounced] = await Promise.all([
        count(
          supabase
            .from("campaign_leads")
            .select("id", { count: "exact", head: true })
            .eq("campaign_id", campaign.id),
        ),
        count(
          supabase
            .from("campaign_leads")
            .select("id", { count: "exact", head: true })
            .eq("campaign_id", campaign.id)
            .not("replied_at", "is", null),
        ),
        count(
          supabase
            .from("emails")
            .select("id", { count: "exact", head: true })
            .eq("campaign_id", campaign.id)
            .not("campaign_step", "is", null)
            .eq("status", "sent"),
        ),
        count(
          supabase
            .from("emails")
            .select("id", { count: "exact", head: true })
            .eq("campaign_id", campaign.id)
            .not("opened_at", "is", null),
        ),
        count(
          supabase
            .from("campaign_leads")
            .select("id", { count: "exact", head: true })
            .eq("campaign_id", campaign.id)
            .eq("status", "bounced"),
        ),
      ]);
      stats.set(campaign.id, { leads, replied, sent, opened, bounced });
    }),
  );

  const rows = (campaigns ?? []).map((campaign) => ({
    ...campaign,
    stats: stats.get(campaign.id) ?? {
      leads: 0,
      replied: 0,
      sent: 0,
      opened: 0,
      bounced: 0,
    },
  }));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="mb-1 text-xl font-semibold text-foreground">
            Kampanje
          </h1>
          <p className="text-sm text-foreground/60">
            Automatizovani nizovi mejlova sa follow up-ovima za projekat{" "}
            {project.name}. Follow up se šalje samo ako odgovor nije stigao.
          </p>
        </div>
        <NewCampaignButton />
      </div>

      <CampaignsNav active="campaigns" />

      {rows.length === 0 ? (
        <div className="rounded-md border p-10 text-center">
          <p className="mb-1 font-medium">Još nema kampanja</p>
          <p className="text-sm text-muted-foreground">
            Napravi kampanju, napiši niz mejlova, dodaj leadove i izaberi naloge
            sa kojih se šalje. Pre toga poveži bar jedan nalog na kartici Email
            nalozi.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-md border lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kampanja</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Leadovi</TableHead>
                  <TableHead className="text-right">Poslato</TableHead>
                  <TableHead className="text-right">Otvoreno</TableHead>
                  <TableHead className="text-right">Odgovori</TableHead>
                  <TableHead className="text-right">Neisporučeno</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-80 font-medium whitespace-normal">
                      <Link
                        href={`/kampanje/${row.id}`}
                        className="break-words hover:underline"
                      >
                        {row.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <CampaignStatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.stats.leads}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.stats.sent}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.track_opens
                        ? `${row.stats.opened} (${percent(row.stats.opened, row.stats.sent)})`
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.stats.replied} (
                      {percent(row.stats.replied, row.stats.leads)})
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.stats.bounced}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:hidden">
            {rows.map((row) => (
              <Link key={row.id} href={`/kampanje/${row.id}`} className="block">
                <MobileCard>
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <span className="min-w-0 font-medium break-words">
                      {row.name}
                    </span>
                    <CampaignStatusBadge status={row.status} />
                  </div>
                  <MobileField label="Leadovi">{row.stats.leads}</MobileField>
                  <MobileField label="Poslato">{row.stats.sent}</MobileField>
                  <MobileField label="Odgovori">
                    {row.stats.replied} (
                    {percent(row.stats.replied, row.stats.leads)})
                  </MobileField>
                </MobileCard>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
