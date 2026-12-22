import "server-only";

import {
  COMMUNICATION_STATUSES,
  CONTACT_TYPES,
  INTERACTION_TYPE_LABELS,
  INTERACTION_TYPES,
  NOTE_TYPE,
  NOT_NOTE_FILTER,
  NO_CATEGORY_LABEL,
  ROLES,
  type Role,
} from "@/lib/constants";
import { categoryLabel, getContactCategories } from "@/lib/categories";
import { getContactStatuses } from "@/lib/contact-status";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { isOneOf } from "@/lib/validate";
import { cache } from "react";

// Agregacija se radi u JS nad svim redovima projekta (fetchAll ih čita u
// delovima od po 1000). Granica pokriva 5000 kontakata sa više mejlova i
// poziva po kontaktu, i služi samo kao zaštita od neograničenog čitanja.
const ROW_LIMIT = 50_000;

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export type CountItem = { label: string; count: number };

export type RecentInteraction = {
  id: number;
  type: string | null;
  notes: string | null;
  created_at: string;
  contactId: number | null;
  contactName: string;
  company: string | null;
};

// Poslednje interakcije se učitavaju sve (do granice), a stranica prikazuje
// prvih nekoliko dok korisnik ne zatraži ceo spisak
const RECENT_INTERACTIONS_LIMIT = 500;

export type UserStats = {
  assignedTotal: number;
  contactedCount: number;
  // Mejlovi poslati iz aplikacije i ručno evidentirana kontaktiranja stoje
  // odvojeno: zbir bi bio veći od broja kontakata i delovao kao greška
  sentEmails: number;
  followUpsSent: number;
  manualLogs: number;
  last30Days: number;
  byType: CountItem[];
  byStatus: CountItem[];
  byCategory: CountItem[];
  recent: RecentInteraction[];
};

// Kontaktirani partneri razvrstani po kategoriji, unutar jednog projekta.
// Broje se RAZLIČITI kontakti kojima je poslat bar jedan mejl, ne redovi u
// tabeli mejlova — dva mejla istom partneru su i dalje jedan kontaktiran
// partner.
// userId izostavljen = ceo tim.
export async function getContactedByCategory(
  projectId: number,
  userId?: number,
): Promise<CountItem[]> {
  const supabase = createClient();

  const [data, categories] = await Promise.all([
    fetchAll((from, to) => {
      const query = supabase
        .from("emails")
        .select("contact_id, contacts(category)")
        .eq("project_id", projectId)
        .eq("status", "sent")
        .not("contact_id", "is", null);
      if (userId !== undefined) query.eq("user_id", userId);
      return query.order("id").range(from, to);
    }, ROW_LIMIT),
    getContactCategories(),
  ]);

  const counts = new Map<string, number>();
  const seen = new Set<number>();
  for (const row of data) {
    if (row.contact_id === null || seen.has(row.contact_id)) continue;
    seen.add(row.contact_id);

    const category = row.contacts?.category;
    const label = categoryLabel(categories, category) ?? NO_CATEGORY_LABEL;

    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  // Fiksan redosled kategorija, "bez kategorije" na kraju i samo ako postoji
  const items: CountItem[] = categories.map((category) => ({
    label: category.label,
    count: counts.get(category.label) ?? 0,
  }));

  const uncategorized = counts.get(NO_CATEGORY_LABEL) ?? 0;
  if (uncategorized > 0) {
    items.push({ label: NO_CATEGORY_LABEL, count: uncategorized });
  }

  return items;
}

function interactionTypeLabel(type: string | null): string {
  if (type && isOneOf(type, INTERACTION_TYPES)) {
    return INTERACTION_TYPE_LABELS[type];
  }
  return type || "Nepoznato";
}

export async function getUserStats(
  projectId: number,
  userId: number,
): Promise<UserStats> {
  const supabase = createClient();

  const [
    assignedRes,
    interactions,
    assignedRows,
    recentRes,
    byCategory,
    sentRes,
    interactionsCountRes,
    sentRows,
  ] = await Promise.all([
    supabase
      .from("assignments")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("user_id", userId),
    fetchAll(
      (from, to) =>
        supabase
          .from("interactions")
          .select("contact_id, type, created_at")
          .eq("project_id", projectId)
          .eq("user_id", userId)
          .order("id")
          .range(from, to),
      ROW_LIMIT,
    ),
    fetchAll(
      (from, to) =>
        supabase
          .from("assignments")
          .select("contact_id")
          .eq("project_id", projectId)
          .eq("user_id", userId)
          .order("id")
          .range(from, to),
      ROW_LIMIT,
    ),
    supabase
      .from("interactions")
      .select(
        "id, type, notes, created_at, contacts(id, first_name, last_name, company)",
      )
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(RECENT_INTERACTIONS_LIMIT),
    getContactedByCategory(projectId, userId),
    supabase
      .from("emails")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .eq("status", "sent"),
    // Pravi count, ne .length nad povučenim redovima — taj bi se tiho
    // zasitio na ROW_LIMIT
    supabase
      .from("interactions")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .or(NOT_NOTE_FILTER),
    // Za follow up-ove treba i broj različitih kontakata kojima je slato, pa
    // ovde idu redovi, ne count
    fetchAll(
      (from, to) =>
        supabase
          .from("emails")
          .select("contact_id")
          .eq("project_id", projectId)
          .eq("user_id", userId)
          .eq("status", "sent")
          .not("contact_id", "is", null)
          .order("id")
          .range(from, to),
      ROW_LIMIT,
    ),
  ]);

  const contacted = new Set<number>();
  const byTypeMap = new Map<string, number>();
  let last30Days = 0;
  const cutoff = Date.now() - THIRTY_DAYS_MS;

  for (const interaction of interactions) {
    // Beleška nije kontaktiranje — vidi se u istoriji kontakta, ali ne ulazi
    // ni u jednu brojku ovde
    if (interaction.type === NOTE_TYPE) continue;

    if (interaction.contact_id !== null) contacted.add(interaction.contact_id);

    const label = interactionTypeLabel(interaction.type);
    byTypeMap.set(label, (byTypeMap.get(label) ?? 0) + 1);

    if (new Date(interaction.created_at).getTime() >= cutoff) last30Days++;
  }

  // Fiksni redosled tipova iz konstanti, pa eventualni nepoznati tipovi
  const byType: CountItem[] = CONTACT_TYPES.map((type) => ({
    label: INTERACTION_TYPE_LABELS[type],
    count: byTypeMap.get(INTERACTION_TYPE_LABELS[type]) ?? 0,
  }));
  for (const [label, count] of byTypeMap) {
    if (!byType.some((item) => item.label === label)) {
      byType.push({ label, count });
    }
  }

  // Status dodeljenih kontakata na ovom projektu; kontakt bez upisanog
  // statusa je "Nije kontaktiran"
  const assignedContactIds = assignedRows
    .map((row) => row.contact_id)
    .filter((id) => id !== null);

  const statuses = await getContactStatuses(
    supabase,
    projectId,
    assignedContactIds,
  );

  const byStatusMap = new Map<string, number>();
  for (const contactId of assignedContactIds) {
    const status =
      statuses.get(contactId)?.communication_status ?? "Nije kontaktiran";
    byStatusMap.set(status, (byStatusMap.get(status) ?? 0) + 1);
  }

  const byStatus: CountItem[] = COMMUNICATION_STATUSES.map((status) => ({
    label: status,
    count: byStatusMap.get(status) ?? 0,
  }));

  const recent: RecentInteraction[] = (recentRes.data ?? []).map((row) => ({
    id: row.id,
    type: row.type,
    notes: row.notes,
    created_at: row.created_at,
    contactId: row.contacts?.id ?? null,
    contactName:
      [row.contacts?.first_name, row.contacts?.last_name]
        .filter(Boolean)
        .join(" ") || "—",
    company: row.contacts?.company ?? null,
  }));

  // Interakcije nemaju kolonu koja razdvaja automatski upis (slanje mejla) od
  // ručnog evidentiranja, pa se ručni dobijaju oduzimanjem
  const sentEmails = sentRes.count ?? 0;
  const interactionsTotal = interactionsCountRes.count ?? interactions.length;

  // Isto pravilo kao u getUsersSummary i lib/email/send.ts: drugi mejl istom
  // kontaktu jeste follow up
  const emailedContacts = new Set(
    sentRows.map((row) => row.contact_id).filter((id) => id !== null),
  );

  return {
    assignedTotal: assignedRes.count ?? 0,
    contactedCount: contacted.size,
    sentEmails,
    followUpsSent: Math.max(0, sentRows.length - emailedContacts.size),
    manualLogs: Math.max(0, interactionsTotal - sentEmails),
    last30Days,
    byType,
    byStatus,
    byCategory,
    recent,
  };
}

export type UserSummaryRow = {
  userId: number;
  name: string;
  role: Role;
  assigned: number;
  // Različiti kontakti koje je korisnik dodirnuo — mejlom iz aplikacije ili
  // ručnim evidentiranjem (poziv, LinkedIn); ponovni dodir istog kontakta se
  // ne broji dvaput
  contacted: number;
  sent: number;
  followUpsSent: number;
  // Različiti kontakti koji su odgovorili na mejl ovog korisnika
  replied: number;
  lastActivity: string | null;
};

// Poslati mejlovi projekta: isti spisak hrani tabelu tima, šablona i
// kampanja, pa se u okviru jednog zahteva čita samo jednom
const loadSentEmails = cache(async (projectId: number) => {
  const supabase = createClient();
  return fetchAll(
    (from, to) =>
      supabase
        .from("emails")
        .select(
          "user_id, contact_id, campaign_id, template_id, replied_at, bounced_at, opened_at",
        )
        .eq("project_id", projectId)
        .eq("status", "sent")
        .order("id")
        .range(from, to),
    ROW_LIMIT,
  );
});

// Ceo tim: i admini i urednici šalju mejlove i pokreću kampanje, pa bez njih
// zbir u tabeli ne bi odgovarao onome što je projekat stvarno uradio
export async function getUsersSummary(
  projectId: number,
): Promise<UserSummaryRow[]> {
  const supabase = createClient();

  const [usersRes, assignments, interactions, emails] = await Promise.all([
    supabase
      .from("users")
      .select("id, full_name, email, role")
      .not("role", "is", null)
      .order("full_name", { ascending: true }),
    fetchAll(
      (from, to) =>
        supabase
          .from("assignments")
          .select("user_id")
          .eq("project_id", projectId)
          .order("id")
          .range(from, to),
      ROW_LIMIT,
    ),
    fetchAll(
      (from, to) =>
        supabase
          .from("interactions")
          .select("user_id, contact_id, created_at")
          .eq("project_id", projectId)
          // Beleška nije kontaktiranje, pa ne ulazi ni u "Kontaktirano" ni u
          // "Poslednja aktivnost" — obe kolone govore o kontaktiranju
          .or(NOT_NOTE_FILTER)
          .order("id")
          .range(from, to),
      ROW_LIMIT,
    ),
    loadSentEmails(projectId),
  ]);

  const assignedByUser = new Map<number, number>();
  for (const row of assignments) {
    if (row.user_id === null) continue;
    assignedByUser.set(row.user_id, (assignedByUser.get(row.user_id) ?? 0) + 1);
  }

  const contactedByUser = new Map<number, Set<number>>();
  const lastActivityByUser = new Map<number, string>();
  for (const row of interactions) {
    if (row.user_id === null) continue;
    if (row.contact_id !== null) {
      addTo(contactedByUser, row.user_id, row.contact_id);
    }
    const last = lastActivityByUser.get(row.user_id);
    if (!last || last < row.created_at) {
      lastActivityByUser.set(row.user_id, row.created_at);
    }
  }

  // Baza nema oznaku da je mejl follow up, pa se izvodi po istom pravilu po
  // kom se pomera i status (lib/email/send.ts): drugi mejl istom kontaktu
  // jeste follow up. Otud: poslati mejlovi − različiti kontakti kojima je slato.
  const sentByUser = new Map<number, number>();
  const emailedByUser = new Map<number, Set<number>>();
  const repliedByUser = new Map<number, Set<number>>();
  for (const row of emails) {
    if (row.contact_id === null) continue;
    sentByUser.set(row.user_id, (sentByUser.get(row.user_id) ?? 0) + 1);
    addTo(emailedByUser, row.user_id, row.contact_id);
    if (row.replied_at) addTo(repliedByUser, row.user_id, row.contact_id);
  }

  return (usersRes.data ?? []).flatMap((user) => {
    if (!user.role || !isOneOf(user.role, ROLES)) return [];
    const sent = sentByUser.get(user.id) ?? 0;
    return [
      {
        userId: user.id,
        name: user.full_name || user.email || `Korisnik #${user.id}`,
        role: user.role,
        assigned: assignedByUser.get(user.id) ?? 0,
        contacted: contactedByUser.get(user.id)?.size ?? 0,
        sent,
        followUpsSent: Math.max(
          0,
          sent - (emailedByUser.get(user.id)?.size ?? 0),
        ),
        replied: repliedByUser.get(user.id)?.size ?? 0,
        lastActivity: lastActivityByUser.get(user.id) ?? null,
      },
    ];
  });
}

function addTo(map: Map<number, Set<number>>, key: number, value: number) {
  const set = map.get(key) ?? new Set<number>();
  set.add(value);
  map.set(key, set);
}

export type OutreachRow = {
  key: string;
  name: string;
  href: string | null;
  sent: number;
  // Različiti kontakti; procenat odgovora se računa prema ovom broju, jer
  // jedan čovek odgovara jednom i kad je dobio tri mejla
  contacts: number;
  replied: number;
  bounced: number;
  // null = otvaranja se ne prate (lični mejlovi i kampanje bez praćenja)
  opened: number | null;
};

type SentEmailRow = Awaited<ReturnType<typeof loadSentEmails>>[number];

function summarize(rows: SentEmailRow[]) {
  const contacts = new Set<number>();
  const replied = new Set<number>();
  const bounced = new Set<number>();
  const opened = new Set<number>();
  for (const row of rows) {
    if (row.contact_id === null) continue;
    contacts.add(row.contact_id);
    if (row.replied_at) replied.add(row.contact_id);
    if (row.bounced_at) bounced.add(row.contact_id);
    if (row.opened_at) opened.add(row.contact_id);
  }
  return {
    sent: rows.length,
    contacts: contacts.size,
    replied: replied.size,
    bounced: bounced.size,
    opened: opened.size,
  };
}

function groupBy(
  rows: SentEmailRow[],
  key: (row: SentEmailRow) => number | null,
): Map<number, SentEmailRow[]> {
  const groups = new Map<number, SentEmailRow[]>();
  for (const row of rows) {
    const id = key(row);
    if (id === null) continue;
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

// Koliko je koji šablon doneo odgovora. Šablon se uz mejl pamti od uvođenja
// ove tabele, pa stariji mejlovi stoje u redu "Bez šablona ili ranije poslato".
export async function getTemplateStats(
  projectId: number,
): Promise<OutreachRow[]> {
  const supabase = createClient();
  const [emails, { data: templates }] = await Promise.all([
    loadSentEmails(projectId),
    supabase.from("email_templates").select("id, name"),
  ]);

  const personal = emails.filter((row) => row.campaign_id === null);
  const groups = groupBy(personal, (row) => row.template_id);
  const names = new Map((templates ?? []).map((t) => [t.id, t.name]));

  const rows: OutreachRow[] = [...groups].map(([id, group]) => ({
    key: String(id),
    name: names.get(id) ?? "Obrisan šablon",
    href: null,
    ...summarize(group),
    opened: null,
  }));
  rows.sort((a, b) => b.contacts - a.contacts);

  const without = personal.filter((row) => row.template_id === null);
  if (without.length > 0) {
    rows.push({
      key: "none",
      name: "Bez šablona ili ranije poslato",
      href: null,
      ...summarize(without),
      opened: null,
    });
  }
  return rows;
}

export async function getCampaignStats(
  projectId: number,
): Promise<OutreachRow[]> {
  const supabase = createClient();
  const [emails, { data: campaigns }] = await Promise.all([
    loadSentEmails(projectId),
    supabase
      .from("campaigns")
      .select("id, name, track_opens, text_only")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false }),
  ]);

  const groups = groupBy(emails, (row) => row.campaign_id);
  return (campaigns ?? []).flatMap((campaign) => {
    const group = groups.get(campaign.id);
    if (!group) return [];
    const stats = summarize(group);
    return [
      {
        key: String(campaign.id),
        name: campaign.name,
        href: `/kampanje/${campaign.id}`,
        ...stats,
        opened:
          campaign.track_opens && !campaign.text_only ? stats.opened : null,
      },
    ];
  });
}
