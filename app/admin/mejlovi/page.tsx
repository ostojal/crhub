import { loadEmailSettings } from "@/lib/screens/admin";
import { AttachmentTemplatesSection } from "@/components/admin/attachment-templates-section";
import { CcBccSection } from "@/components/admin/cc-bcc-section";
import { EmailTemplatesSection } from "@/components/admin/email-templates-section";
import { FollowUpSettingsSection } from "@/components/admin/follow-up-settings-section";
import { CampaignsNav } from "@/components/campaigns/campaigns-nav";
import { loadCampaignNames } from "@/lib/screens/campaigns";
import { requireRole } from "@/lib/dal";
import { requireActiveProject } from "@/lib/projects";

export default async function AdminEmailsPage() {
  const me = await requireRole("admin");
  const project = await requireActiveProject();

  const [data, campaigns] = await Promise.all([
    loadEmailSettings(project).catch((error: Error) => error),
    loadCampaignNames(project),
  ]);
  if (data instanceof Error) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <p className="text-sm text-red-500">
          Greška pri učitavanju podataka: {data.message}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:py-8">
      <h1 className="mb-1 text-xl font-semibold text-foreground">
        Mejl šabloni
      </h1>
      <p className="mb-4 text-sm text-foreground/60">
        Šabloni, prilozi, CC/BCC adrese i podsetnici za follow up koje tim
        koristi pri slanju mejlova. Šabloni i prilozi važe za projekat{" "}
        {project.name}; CC/BCC adrese i podsetnici su zajednički za sve
        projekte.
      </p>

      <CampaignsNav active="templates" role={me.role} />

      <div className="space-y-6">
        <EmailTemplatesSection
          templates={data.templates}
          campaigns={campaigns}
        />
        <AttachmentTemplatesSection attachments={data.attachments} />
        <CcBccSection options={data.ccOptions} />
        <FollowUpSettingsSection settings={data.followUpSettings} />
      </div>
    </div>
  );
}
