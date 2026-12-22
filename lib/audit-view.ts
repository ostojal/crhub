import { readChanges, type ContactChange } from "@/lib/contacts/changes";
import { ROLE_LABELS, ROLES } from "@/lib/constants";
import { STAGE_LABELS, formatMoney } from "@/lib/companies/stages";
import type { AuditLogRow, Json } from "@/lib/database.types";
import { isOneOf } from "@/lib/validate";

const CAMPAIGN_STATUS: Record<string, string> = {
  draft: "nacrt",
  active: "aktivna",
  paused: "pauzirana",
  completed: "završena",
};

function text(value: Json | undefined): string | null {
  if (typeof value === "number") return String(value);
  return typeof value === "string" && value ? value : null;
}

function change(from: string | null, to: string | null): string {
  return `${from ?? "prazno"} → ${to ?? "prazno"}`;
}

function role(value: Json | undefined): string {
  const name = text(value);
  if (!name) return "bez pristupa";
  return isOneOf(name, ROLES) ? ROLE_LABELS[name] : name;
}

function stage(value: Json | undefined): string | null {
  const name = text(value);
  return name && name in STAGE_LABELS
    ? STAGE_LABELS[name as keyof typeof STAGE_LABELS]
    : name;
}

// Red istorije izmena kao rečenica; izmene pojedinih polja idu ispod nje
export function describeAudit(row: Pick<AuditLogRow, "action" | "details">): {
  title: string;
  lines: string[];
  changes: ContactChange[];
} {
  const d = row.details ?? {};
  const plain = (title: string, lines: string[] = []) => ({
    title,
    lines,
    changes: [],
  });

  switch (row.action) {
    case "contact.create":
      return plain("Kontakt je dodat");
    case "contact.update":
      return {
        title: "Izmenjeni podaci",
        lines: [],
        changes: readChanges(d.changes),
      };
    case "contact.delete":
      return plain("Prebačen u korpu");
    case "contact.restore":
      return plain("Vraćen iz korpe");
    case "contact.purge":
      return plain("Trajno obrisan");
    case "contact.merge":
      return plain("Spojen sa duplikatima", [text(d.merged) ?? ""]);
    case "contact.import":
      return plain("Uvoz kontakata iz CSV-a", [
        `dodato ${text(d.created) ?? 0}, dopunjeno ${text(d.updated) ?? 0}`,
      ]);
    case "status.change":
      return plain(
        "to" in d
          ? `Status: ${change(text(d.from), text(d.to))}`
          : `Oznaka: ${change(text(d.tagFrom), text(d.tagTo))}`,
        "to" in d && "tagTo" in d
          ? [`Oznaka: ${change(text(d.tagFrom), text(d.tagTo))}`]
          : [],
      );
    case "assignment.add":
      return plain(
        `Dodeljen: ${text(d.to) ?? "?"}`,
        text(d.from) ? [`Ranije: ${text(d.from)}`] : [],
      );
    case "assignment.remove":
      return plain(
        `Uklonjena dodela${text(d.from) ? `: ${text(d.from)}` : ""}`,
      );
    case "email.cancelled":
      return plain("Otkazan zakazani mejl", [
        [text(d.to), text(d.reason)].filter(Boolean).join(" · "),
      ]);
    case "company.update":
      return {
        title: "Izmenjena firma",
        lines: [],
        changes: readChanges(d.changes),
      };
    case "company.merge":
      return plain("Spojene firme", [text(d.merged) ?? ""]);
    case "partnership.change": {
      const lines: string[] = [];
      if (d.removed) {
        const value =
          typeof d.valueFrom === "number"
            ? formatMoney(d.valueFrom, d.currencyFrom === "RSD" ? "RSD" : "EUR")
            : null;
        return plain("Firma skinuta sa table", [
          [stage(d.stageFrom), value, text(d.notes)]
            .filter(Boolean)
            .join(" · "),
        ]);
      }
      if ("stageTo" in d) {
        lines.push(`Faza: ${change(stage(d.stageFrom), stage(d.stageTo))}`);
      }
      if ("valueTo" in d) {
        const money = (value: Json | undefined, currency: Json | undefined) =>
          typeof value === "number"
            ? formatMoney(value, currency === "RSD" ? "RSD" : "EUR")
            : null;
        lines.push(
          `Vrednost: ${change(
            money(d.valueFrom, d.currencyFrom),
            money(d.valueTo, d.currencyTo),
          )}`,
        );
      }
      if (d.filled) lines.push(`Popunjeno iz statusa: ${text(d.filled)}`);
      return plain("Izmenjeno partnerstvo", lines);
    }
    case "user.role":
      return plain(`Uloga: ${role(d.from)} → ${role(d.to)}`);
    case "user.delete":
      return plain("Korisnik je obrisan");
    case "campaign.status": {
      const name = (value: Json | undefined) =>
        CAMPAIGN_STATUS[text(value) ?? ""] ?? text(value) ?? "?";
      return plain(`Kampanja: ${name(d.from)} → ${name(d.to)}`);
    }
    default:
      return plain(row.action);
  }
}
