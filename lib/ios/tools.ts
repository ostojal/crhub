import "server-only";

import { getContactEmails } from "@/lib/actions/contact-tools";
import { importContacts } from "@/lib/actions/contacts";
import { getComposeContext } from "@/lib/actions/emails";
import {
  importCampaignLeads,
  type SequenceStepInput,
} from "@/lib/actions/campaigns";
import { LEAD_FIELDS } from "@/lib/campaigns/csv";
import { renderCampaignText, spintaxSeed } from "@/lib/campaigns/render";
import {
  emailDomain,
  isDomain,
  suggestDomainFix,
} from "@/lib/contacts/email-tools";
import { CONTACT_IMPORT_FIELDS } from "@/lib/contacts/import-fields";
import {
  buildContactRows,
  buildLeadRows,
  CUSTOM_COLUMN,
  guessContactTargets,
  guessLeadTargets,
  SKIP_COLUMN,
  type ContactColumn,
  type LeadColumn,
} from "@/lib/csv-import";
import { checkRole } from "@/lib/dal";
import {
  htmlToText,
  isEmptyHtml,
  looksLikeHtml,
  textToHtml,
} from "@/lib/email/html";
import {
  applyPlaceholders,
  emptyPlaceholders,
  PLACEHOLDER_INFO,
  PLACEHOLDER_TOKENS,
  resolvePlaceholder,
} from "@/lib/email/placeholders";
import { replySubject } from "@/lib/email/reply";
import { fullSalutation, vocativeOf } from "@/lib/email/salutation";
import { sanitizeEmailHtml } from "@/lib/email/sanitize";
import { FULL_NAME_FIELDS } from "@/lib/person-name";
import { getActiveProject, getProjects } from "@/lib/projects";
import { setActiveProject } from "@/lib/actions/projects";
import { createClient } from "@/lib/supabase/server";
import { findCampaign, loadCampaignSequence } from "@/lib/screens/campaigns";
import { isId, normalizeEmail } from "@/lib/validate";

// Ono što na sajtu računa pretraživač (popunjavanje šablona, prepoznavanje
// kolona, pregled mejla), a aplikaciji treba gotovo. Ista pravila, na serveru.

const NO_PERMISSION = { ok: false, error: "Nemaš dozvolu za ovu akciju." };

// Kompozer: šabloni stižu već popunjeni podacima kontakta
export async function iosCompose(contactId: number) {
  const context = await getComposeContext(contactId);
  if (!context.ok) return context;
  const { contact, sender, signature, templates, ...rest } = context;
  const fill = (text: string) => applyPlaceholders(text, contact, sender);
  const asHtml = (text: string) =>
    looksLikeHtml(text) ? text : textToHtml(text);
  // Potpis ide na dno poruke, odvojen praznim redom (kao u Gmailu)
  const signatureBlock = signature ? `<br><br>${asHtml(fill(signature))}` : "";
  return {
    ...rest,
    email: contact.email,
    signatureBlock,
    templates: templates.map((template) => ({
      id: template.id,
      name: template.name,
      subject: fill(template.subject),
      body: `${asHtml(fill(template.body))}${signatureBlock}`,
      gaps: emptyPlaceholders(
        `${template.subject}\n${template.body}`,
        contact,
      ).map((token) => PLACEHOLDER_INFO[token]?.label ?? token),
    })),
    placeholders: PLACEHOLDER_TOKENS.map((key) => ({
      key,
      label: PLACEHOLDER_INFO[key]?.label ?? key,
      example: resolvePlaceholder(key, contact, sender) || null,
    })),
  };
}

// Kako će kontakt biti oslovljen, dok se popunjava obrazac
export async function iosSalutation(input: {
  firstName: string;
  gender: string;
  vocative: string;
}) {
  if (!(await checkRole("admin", "editor", "user"))) return NO_PERMISSION;
  const gender =
    input.gender === "m" || input.gender === "f" ? input.gender : null;
  const firstName = String(input.firstName ?? "").trim();
  return {
    ok: true,
    salutation: fullSalutation({
      first_name: firstName || null,
      gender,
      vocative: String(input.vocative ?? ""),
    }),
    vocative: vocativeOf(firstName, gender),
  };
}

// Pregled koraka kampanje sa podacima prvog leada, i pre čuvanja
export async function iosPreviewStep(
  campaignId: number,
  steps: SequenceStepInput[],
  stepIndex: number,
  variantIndex: number,
) {
  const [me, project, campaign] = await Promise.all([
    checkRole("admin", "editor"),
    getActiveProject(),
    findCampaign(campaignId),
  ]);
  if (!me || !campaign || campaign.project_id !== project?.id) {
    return NO_PERMISSION;
  }
  const step = Array.isArray(steps) ? steps[stepIndex] : undefined;
  const variant = step?.variants[variantIndex];
  if (!step || !variant) return { ok: false, error: "Nepoznat korak." };

  const { sample, accounts } = await loadCampaignSequence(campaign);
  const account = accounts[0] ?? null;
  const render = (text: string, html: boolean) =>
    renderCampaignText(String(text ?? ""), {
      contact: sample?.contact ?? {
        first_name: "Petar",
        last_name: "Petrović",
        company: "Primer d.o.o.",
        job_title: "Direktor marketinga",
        city: "Beograd",
      },
      sender: account
        ? { full_name: account.from_name, email: account.email }
        : { full_name: "Tvoje Ime", email: "ti@firma.rs" },
      custom: sample?.custom ?? {},
      seed: spintaxSeed(sample?.seedId ?? 1, stepIndex + 1),
      html,
    });
  const body = isEmptyHtml(variant.body) ? "" : render(variant.body, true);
  const full = account?.signature
    ? `${body}<br><br>${account.signature}`
    : body;
  return {
    ok: true,
    subject:
      stepIndex > 0 && step.sameThread
        ? replySubject(render(steps[0]?.variants[0]?.subject ?? "", false))
        : render(variant.subject, false),
    html: sanitizeEmailHtml(full),
    // Kampanja može da šalje i čist tekst
    text: htmlToText(full),
    sampleEmail: sample?.email ?? null,
  };
}

// Prvi redovi CSV-a → kom polju pripada koja kolona
export async function iosGuessColumns(
  kind: "contacts" | "leads",
  rows: string[][],
  hasHeader: boolean,
) {
  if (!(await checkRole("admin", "editor"))) return NO_PERMISSION;
  const isLeads = kind === "leads";
  return {
    ok: true,
    targets: isLeads
      ? guessLeadTargets(rows, hasHeader)
      : guessContactTargets(rows, hasHeader),
    fields: [
      { key: SKIP_COLUMN, label: "Preskoči" },
      ...FULL_NAME_FIELDS,
      ...(isLeads ? LEAD_FIELDS : CONTACT_IMPORT_FIELDS),
    ]
      .map(({ key, label }) => ({ key: key as string, label: label as string }))
      .concat(
        isLeads && hasHeader
          ? [{ key: CUSTOM_COLUMN, label: "Dodatno polje" }]
          : [],
      ),
  };
}

export async function iosImportContacts(
  rows: string[][],
  targets: ContactColumn[],
  options: { category: string | null; fillEmpty: boolean },
) {
  const built = buildContactRows(rows, targets);
  if (built.length === 0) {
    return {
      ok: true,
      created: 0,
      updated: 0,
      skipped: 0,
      invalid: 0,
      unknownCategories: [],
    };
  }
  return importContacts(built, options);
}

export async function iosImportLeads(
  campaignId: number,
  rows: string[][],
  targets: LeadColumn[],
  headers: string[],
) {
  const built = buildLeadRows(rows, targets, headers).filter((r) => r.email);
  if (built.length === 0) {
    return { ok: true, added: 0, created: 0, skipped: 0, invalid: 0 };
  }
  return importCampaignLeads(campaignId, built);
}

// Kontakti sa mejlom, razvrstani koliko može bez DNS-a. `domain` je prazan
// kad domen ne treba proveravati.
export async function iosContactEmails() {
  const result = await getContactEmails();
  if (!result.ok) return result;
  return {
    ok: true,
    contacts: result.contacts.map((contact) => {
      const domain = emailDomain(contact.email);
      const valid =
        !!normalizeEmail(contact.email) && !!domain && isDomain(domain);
      const fix = valid ? suggestDomainFix(domain) : null;
      return {
        id: contact.id,
        name: contact.name || contact.company || "Bez imena",
        email: contact.email,
        problem: !valid ? "invalid" : fix ? "typo" : null,
        fix,
        domain: valid && !fix ? domain : null,
      };
    }),
  };
}

// Poruka iz obaveštenja može da bude sa drugog projekta, pa se prvo prelazi
// na njega (isto što i /api/inbox/[id]/open na sajtu)
export async function iosOpenMessage(id: number) {
  const me = await checkRole("admin", "editor", "user");
  if (!me) return NO_PERMISSION;
  if (!isId(id)) return { ok: false, error: "Nepoznata poruka." };

  const [{ data: message }, projects, active] = await Promise.all([
    createClient()
      .from("inbox_messages")
      .select("project_id, user_id")
      .eq("id", id)
      .maybeSingle(),
    getProjects(),
    getActiveProject(),
  ]);
  const project = projects.find((row) => row.id === message?.project_id);
  if (!project || (me.role === "user" && message?.user_id !== me.id)) {
    return { ok: false, error: "Poruka ne postoji ili nemaš pristup." };
  }
  return project.id === active?.id
    ? { ok: true }
    : setActiveProject(project.slug);
}
