import { CampaignsNav } from "@/components/campaigns/campaigns-nav";
import { NewCampaignButton } from "@/components/campaigns/new-campaign-button";
import { CampaignStatusBadge } from "@/components/campaigns/status-badges";
import { LinkPending } from "@/components/link-pending";
import { PageRefresh } from "@/components/page-refresh";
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

function percent(part: number, whole: number): string {
  if (whole === 0) return "—";
  return `${Math.round((part / whole) * 1000) / 10}%`;
}

export default async function CampaignsPage() {
  await requireRole("admin", "editor");
  const project = await requireActiveProject();
  const supabase = createClient();

  // Brojevi se računaju u bazi i stižu istim upitom, umesto po pet zasebnih za
  // svaku kampanju
  const { data: campaigns, error } = await supabase
    .from("campaigns")
    .select(
      "id, name, status, track_opens, created_at, started_at, leads:campaign_leads(count), replied:campaign_leads(count), bounced:campaign_leads(count), sent:emails(count), opened:emails(count)",
    )
    .eq("project_id", project.id)
    .not("replied.replied_at", "is", null)
    .eq("bounced.status", "bounced")
    .not("sent.campaign_step", "is", null)
    .eq("sent.status", "sent")
    .not("opened.opened_at", "is", null)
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

  const rows = (campaigns ?? []).map((campaign) => ({
    ...campaign,
    stats: {
      leads: campaign.leads[0]?.count ?? 0,
      replied: campaign.replied[0]?.count ?? 0,
      sent: campaign.sent[0]?.count ?? 0,
      opened: campaign.opened[0]?.count ?? 0,
      bounced: campaign.bounced[0]?.count ?? 0,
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
        <div className="flex flex-wrap items-center gap-3">
          <PageRefresh auto />
          <NewCampaignButton />
        </div>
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
                        <LinkPending className="inline" />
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
                      <LinkPending className="inline" />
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
