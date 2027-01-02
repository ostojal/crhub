import "server-only";

import type { MyContact } from "@/components/my-contacts/my-contacts-view";
import type { ContactRow } from "@/components/contacts-table/columns";
import {
  getCampaignStats,
  getContactedByCategory,
  getTemplateStats,
  getUserStats,
  getUsersSummary,
} from "@/lib/analytics";
import { describeAudit } from "@/lib/audit-view";
import { BUILTIN_PLACEHOLDERS } from "@/lib/campaigns/render";
import { CAMPAIGN_TIMEZONES, SMTP_PRESETS } from "@/lib/campaigns/constants";
import { hasTerm, termLabel } from "@/lib/campaigns/lead-term";
import {
  describeWindow,
  nextWindowStart,
  zonedIsoDay,
} from "@/lib/campaigns/time";
import { getContactCategories } from "@/lib/categories";
import { loadBoard, loadCompanies, loadDuplicates } from "@/lib/companies/load";
import { type Role } from "@/lib/constants";
import { hasContactAccess, type CurrentUser } from "@/lib/dal";
import type { AuditLogRow } from "@/lib/database.types";
import { isoDay } from "@/lib/dates";
import { PLACEHOLDER_INFO, PLACEHOLDER_TOKENS } from "@/lib/email/placeholders";
import { fullSalutation } from "@/lib/email/salutation";
import { unreadInProject } from "@/lib/inbox-unread";
import { getInterestTags } from "@/lib/interest-tags";
import { pageParam, param, type SearchParams } from "@/lib/page-param";
import { getActiveProject, getProjects, type Project } from "@/lib/projects";
import { loadEmailAccounts } from "@/lib/screens/accounts";
import {
  AUDIT_FILTERS,
  loadAuditLog,
  loadCategoryList,
  loadEmailSettings,
  loadProjectList,
  loadTagList,
  loadTrash,
  loadUsers,
} from "@/lib/screens/admin";
import {
  findCampaign,
  loadCampaignLeads,
  loadCampaignOverview,
  loadCampaigns,
  loadCampaignSequence,
  loadCampaignSettings,
} from "@/lib/screens/campaigns";
import { findCompany, loadCompany } from "@/lib/screens/company";
import { loadContactDetail } from "@/lib/screens/contact";
import { loadContactsList } from "@/lib/screens/contacts";
import { loadEmails } from "@/lib/screens/emails";
import { loadAdminDashboard } from "@/lib/screens/home";
import { loadInbox, loadInboxDetail } from "@/lib/screens/inbox";
import { loadMyContacts } from "@/lib/screens/my-contacts";
import { loadTemplateList } from "@/lib/screens/templates";
import { createClient } from "@/lib/supabase/server";
import { loadTasks } from "@/lib/tasks";
import { getTeam } from "@/lib/team";
import { isId } from "@/lib/validate";

// Podaci za izvorne ekrane aplikacije. Upiti su isti kao za strane na sajtu
// (lib/screens), a ovde se samo slažu u oblik koji aplikacija prikazuje.
// Rečnici čiji su ključevi podaci (mejl, kategorija) šalju se kao nizovi, jer
// aplikacija pri čitanju menja nazive ključeva.

type Context = { me: CurrentUser; project: Project; params: SearchParams };

// Baca se kad ono što se traži ne postoji ili korisnik nema pristup
export class NotFoundError extends Error {}

type Screen = {
  roles: readonly Role[];
  load: (context: Context) => Promise<unknown>;
};

const EVERYONE = ["admin", "editor", "user"] as const;
const MANAGERS = ["admin", "editor"] as const;
const ADMIN = ["admin"] as const;

function idParam(params: SearchParams, key = "id"): number {
  const id = Number(param(params, key));
  if (!isId(id)) throw new NotFoundError("Nepoznata stavka.");
  return id;
}

function fullName(
  person: { first_name?: string | null; last_name?: string | null },
  fallback = "—",
): string {
  return (
    [person.first_name, person.last_name].filter(Boolean).join(" ") || fallback
  );
}

// Kontakt u jednom obliku za sve spiskove
function contactItem(contact: ContactRow) {
  const { assignments, contact_status, ...rest } = contact;
  const assignee = assignments[0]?.users ?? null;
  return {
    ...rest,
    name: fullName(contact),
    status: contact_status?.[0]?.communication_status ?? null,
    interest_tag: contact_status?.[0]?.interest_tag ?? null,
    assigneeId: assignee?.id ?? null,
    assigneeName: assignee ? (assignee.full_name ?? "Korisnik") : null,
  };
}

function myContactItem(contact: MyContact) {
  return { ...contact, name: fullName(contact) };
}

function auditItems(
  entries: Pick<
    AuditLogRow,
    | "id"
    | "action"
    | "actor"
    | "subject"
    | "details"
    | "created_at"
    | "contact_id"
  >[],
  names: Record<string, string>,
) {
  return entries.map((entry) => {
    const { title, lines, changes } = describeAudit(entry);
    return {
      id: entry.id,
      title,
      lines: lines.filter(Boolean),
      changes,
      actor: names[entry.actor.toLowerCase()] ?? entry.actor,
      createdAt: entry.created_at,
      subject: entry.subject,
      contactId: entry.action === "contact.purge" ? null : entry.contact_id,
    };
  });
}

function placeholderList(keys: string[], custom: string[] = []) {
  return [
    ...[...new Set(keys)].map((key) => ({
      key,
      label: PLACEHOLDER_INFO[key]?.label ?? key,
      example: PLACEHOLDER_INFO[key]?.example ?? null,
    })),
    ...custom
      .filter((key) => !keys.includes(key))
      .map((key) => ({ key, label: "Polje iz CSV-a", example: null })),
  ];
}

async function loadHome({ me, project }: Context) {
  if (me.role !== "admin") {
    return { stats: await getUserStats(project.id, me.id) };
  }
  const { tiles, rows } = await loadAdminDashboard(project.id);
  return { tiles, team: rows };
}

async function loadCampaignScreen({ project, params }: Context) {
  const campaign = await findCampaign(idParam(params));
  if (!campaign || campaign.project_id !== project.id) {
    throw new NotFoundError("Kampanja ne postoji na ovom projektu.");
  }
  const nextStart = nextWindowStart(campaign);
  const header = {
    id: campaign.id,
    name: campaign.name,
    status: campaign.status,
    window:
      campaign.status === "active" && nextStart
        ? describeWindow(nextStart, campaign.timezone)
        : null,
  };

  switch (param(params, "tab")) {
    case "sekvenca": {
      const [
        { initialSteps, customKeys, sample, accounts, textOnly },
        templates,
      ] = await Promise.all([
        loadCampaignSequence(campaign),
        loadTemplateList(campaign.project_id),
      ]);
      return {
        ...header,
        sequence: {
          steps: initialSteps,
          placeholders: placeholderList(BUILTIN_PLACEHOLDERS, customKeys),
          sampleEmail: sample?.email ?? null,
          accounts: accounts.map(({ id, email }) => ({ id, email })),
          textOnly,
          templates,
          templatePlaceholders: placeholderList(PLACEHOLDER_TOKENS),
        },
      };
    }
    case "leadovi": {
      const data = await loadCampaignLeads(campaign, {
        status: param(params, "status"),
        search: param(params, "q") ?? "",
        page: pageParam(params),
      });
      const today = zonedIsoDay(new Date(), campaign.timezone);
      return {
        ...header,
        leads: {
          items: data.leads.map((lead) => ({
            ...lead,
            salutation: fullSalutation({
              first_name: lead.firstName,
              gender: lead.gender,
              vocative: lead.vocative,
            }),
            hasTerm: hasTerm(lead, today),
            termLabel: hasTerm(lead, today) ? termLabel(lead) : null,
          })),
          total: data.total,
          counts: Object.entries(data.counts).map(([status, count]) => ({
            status,
            count,
          })),
          stepCount: data.stepCount,
          page: data.page,
          pageCount: Math.max(1, Math.ceil(data.total / data.pageSize)),
          today,
          timezone: campaign.timezone,
          sendDays: campaign.send_days,
          windowStart: campaign.window_start,
          windowEnd: campaign.window_end,
        },
      };
    }
    case "podesavanja": {
      const settings = await loadCampaignSettings(campaign.id);
      if (!settings) throw new NotFoundError("Kampanja ne postoji.");
      return {
        ...header,
        settings: { ...settings, timezones: CAMPAIGN_TIMEZONES },
      };
    }
    default: {
      const { leadCounts, accountNames, ...overview } =
        await loadCampaignOverview(campaign);
      return {
        ...header,
        overview: {
          ...overview,
          leadCounts: Object.entries(leadCounts).map(([status, count]) => ({
            status,
            count,
          })),
          accounts: Object.entries(accountNames).map(([id, email]) => ({
            id: Number(id),
            email,
          })),
        },
      };
    }
  }
}

export const SCREENS: Record<string, Screen> = {
  pocetna: { roles: EVERYONE, load: loadHome },

  kontakti: {
    roles: MANAGERS,
    load: async ({ project, params }) => {
      const { contacts, assignees, campaigns, ...rest } =
        await loadContactsList(project, params);
      return {
        contacts: contacts.map(contactItem),
        assignees: assignees.map((user) => ({
          id: user.id,
          name: user.full_name || user.email || `Korisnik #${user.id}`,
        })),
        campaigns,
        count: rest.count,
        page: rest.page,
        pageCount: rest.pageCount,
      };
    },
  },

  "moji-kontakti": {
    roles: ["user"],
    load: async ({ me, project }) => ({
      contacts: (await loadMyContacts(me.id, project)).contacts.map(
        myContactItem,
      ),
    }),
  },

  kontakt: {
    roles: EVERYONE,
    load: async ({ me, project, params }) => {
      const id = idParam(params);
      // Admin i urednik otvaraju svaki kontakt (admin i iz korpe)
      const access =
        me.role !== "user"
          ? Promise.resolve(me)
          : hasContactAccess(me, id, project.id).then((ok) => (ok ? me : null));
      const detail = await loadContactDetail(access, project, id);
      if (!detail) {
        throw new NotFoundError("Kontakt ne postoji ili nemaš pristup.");
      }
      const { contact, status, names } = detail;
      const { contact_status, assignments, ...fields } = contact;
      void contact_status;
      return {
        contact: {
          ...fields,
          name: detail.name,
          status: status?.communication_status ?? null,
          interest_tag: status?.interest_tag ?? null,
          email_pending: detail.hasPendingEmail,
          email_blocked: detail.blocked?.reason ?? null,
          assigneeId: assignments[0]?.users?.id ?? null,
          assigneeName: detail.assigneeName,
        },
        blockedSince: detail.blocked?.since ?? null,
        deletedAt: contact.deleted_at,
        deletedBy: contact.deleted_by
          ? (names[contact.deleted_by.toLowerCase()] ?? contact.deleted_by)
          : null,
        interactions: detail.interactions.map((row) => ({
          id: row.id,
          type: row.type,
          notes: row.notes,
          createdAt: row.created_at,
          who: row.users?.full_name || row.users?.email || "—",
          canEdit: me.role === "admin" || row.user_id === me.id,
        })),
        emails: detail.emails,
        tasks: detail.tasks,
        audit: auditItems(detail.audit, names),
        team: detail.team,
        today: isoDay(),
      };
    },
  },

  firme: {
    roles: MANAGERS,
    load: async ({ project, params }) => {
      const pageSize = 50;
      const all = await loadCompanies(
        createClient(),
        project.id,
        param(params, "q") ?? "",
      );
      const page = pageParam(params);
      return {
        companies: all.slice((page - 1) * pageSize, page * pageSize),
        count: all.length,
        page,
        pageCount: Math.max(1, Math.ceil(all.length / pageSize)),
      };
    },
  },

  tabla: {
    roles: MANAGERS,
    load: async ({ project }) => ({
      cards: await loadBoard(createClient(), project.id),
    }),
  },

  duplikati: { roles: ADMIN, load: () => loadDuplicates(createClient()) },

  firma: {
    roles: MANAGERS,
    load: async ({ project, params }) => {
      const found = await findCompany(param(params, "naziv") ?? "");
      if (!found) throw new NotFoundError("Firma ne postoji.");
      const data = await loadCompany(found, project);
      return {
        company: data.company,
        partnership: data.partnership,
        suggested: data.suggested,
        contacted: data.contacted,
        contacts: data.contacts.map((contact) => ({
          id: contact.id,
          name: contact.name,
          job_title: contact.job_title,
          email: contact.email,
          phone: contact.phone,
          mobile_phone: contact.mobile_phone,
          city: contact.city,
          status: contact.status,
          interest_tag: contact.tag?.value ?? null,
          email_pending: data.pendingEmail.has(contact.id),
          email_blocked:
            data.blocked.get(contact.email?.trim().toLowerCase() ?? "")
              ?.reason ?? null,
          assigneeName: contact.assignee,
          interactionCount: contact.interactionCount,
        })),
        audit: auditItems(data.audit, data.names),
      };
    },
  },

  mejlovi: {
    roles: EVERYONE,
    load: async ({ me, project }) => {
      const data = await loadEmails(me, project);
      if (data.error) throw new Error(data.error.message);
      return {
        connection: data.connection,
        signature: data.signature,
        emails: data.emails,
        followUp: data.queue.followUp,
        call: data.queue.call,
        placeholders: placeholderList(PLACEHOLDER_TOKENS),
      };
    },
  },

  inbox: {
    roles: EVERYONE,
    load: async ({ me, project, params }) => {
      // Otvorena poruka ima svoj ekran, pa se ovde ne učitava
      const data = await loadInbox(me, project, { ...params, m: undefined });
      if (data.error && data.error.code !== "PGRST103") {
        throw new Error(data.error.message);
      }
      return {
        messages: data.messages,
        unread: data.unread,
        campaigns: data.campaigns,
        page: data.page,
        pageCount: data.pageCount,
      };
    },
  },

  poruka: {
    roles: EVERYONE,
    load: async ({ me, project, params }) => {
      const detail = await loadInboxDetail(idParam(params), me, project.id);
      if (!detail) {
        throw new NotFoundError("Poruka ne postoji ili nemaš pristup.");
      }
      return detail;
    },
  },

  zadaci: {
    roles: EVERYONE,
    load: async ({ me, project, params }) => {
      const isManager = me.role !== "user";
      const supabase = createClient();
      const [tasks, team, { data: profile }] = await Promise.all([
        loadTasks(supabase, {
          projectId: project.id,
          userId:
            isManager && param(params, "ko") === "tim" ? undefined : me.id,
        }),
        isManager ? getTeam(supabase) : [],
        supabase
          .from("users")
          .select("daily_digest")
          .eq("id", me.id)
          .maybeSingle(),
      ]);
      return {
        ...tasks,
        team,
        today: isoDay(),
        digest: profile?.daily_digest ?? false,
      };
    },
  },

  kampanje: {
    roles: MANAGERS,
    load: async ({ project }) => ({
      campaigns: (await loadCampaigns(project)).map((campaign) => ({
        id: campaign.id,
        name: campaign.name,
        status: campaign.status,
        trackOpens: campaign.track_opens,
        createdAt: campaign.created_at,
        ...campaign.stats,
      })),
    }),
  },

  kampanja: { roles: MANAGERS, load: loadCampaignScreen },

  nalozi: {
    roles: MANAGERS,
    load: async () => ({
      ...(await loadEmailAccounts()),
      presets: SMTP_PRESETS,
    }),
  },

  analitika: {
    roles: EVERYONE,
    load: async ({ me, project, params }) => {
      if (me.role === "user") {
        return { stats: await getUserStats(project.id, me.id) };
      }
      if (param(params, "user")) {
        return {
          stats: await getUserStats(project.id, idParam(params, "user")),
        };
      }
      const [team, byCategory, templates, campaigns, stats] = await Promise.all(
        [
          getUsersSummary(project.id),
          getContactedByCategory(project.id),
          getTemplateStats(project.id),
          getCampaignStats(project.id),
          me.role === "editor" ? getUserStats(project.id, me.id) : null,
        ],
      );
      return { team, byCategory, templates, campaigns, stats };
    },
  },

  korisnici: {
    roles: ADMIN,
    load: async () => ({ users: await loadUsers() }),
  },

  sabloni: {
    roles: ADMIN,
    load: async ({ project }) => ({
      ...(await loadEmailSettings(project)),
      placeholders: placeholderList(PLACEHOLDER_TOKENS),
    }),
  },

  kategorije: { roles: ADMIN, load: () => labelScreen(loadCategoryList()) },
  oznake: { roles: ADMIN, load: () => labelScreen(loadTagList()) },

  istorija: {
    roles: ADMIN,
    load: async ({ params }) => {
      const data = await loadAuditLog(params);
      if (data.error) throw new Error(data.error.message);
      return {
        entries: auditItems(data.items, data.names),
        filters: AUDIT_FILTERS.map(({ value, label }) => ({ value, label })),
        page: data.page,
        pageCount: data.pageCount,
      };
    },
  },

  korpa: {
    roles: ADMIN,
    load: async ({ params }) => {
      const { error, ...trash } = await loadTrash(params);
      if (error) throw new Error(error.message);
      return trash;
    },
  },
};

async function labelScreen(
  list: ReturnType<typeof loadCategoryList> | ReturnType<typeof loadTagList>,
) {
  const { items, counts, tableError } = await list;
  return {
    items: items.map((item) => ({
      ...item,
      count: (counts as Record<string, number>)[item.value] ?? 0,
    })),
    editable: !tableError,
  };
}

// Ekran Projekti radi i kad nijedan projekat nije podešen
export async function loadProjectsScreen() {
  return { projects: (await loadProjectList()).projects };
}

// Ono što treba svim ekranima: ko je prijavljen, projekat i liste za izbor
export async function loadSession(me: CurrentUser) {
  const [project, projects, categories, tags] = await Promise.all([
    getActiveProject(),
    getProjects(),
    getContactCategories(),
    getInterestTags(),
  ]);
  return {
    me,
    project,
    projects,
    categories,
    tags,
    inboxUnread: project
      ? await unreadInProject(createClient(), me, project.id)
      : 0,
  };
}
