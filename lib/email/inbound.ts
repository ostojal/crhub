import "server-only";

import { simpleParser, type AddressObject } from "mailparser";

// Primljena poruka, nezavisno od toga da li je stigla preko Gmail API-ja ili
// IMAP-a. Sva zaglavlja su malim slovima.
export type InboundMessage = {
  providerId: string;
  gmailThreadId: string | null;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  fromEmail: string;
  fromName: string | null;
  toEmail: string | null;
  subject: string | null;
  date: Date;
  text: string | null;
  html: string | null;
  headers: Map<string, string>;
};

// Najviše ovoliko sadržaja se čuva po poruci (citirana istorija niti ume da
// bude ogromna)
export const MAX_STORED_BODY_CHARS = 100_000;

// "<a@b> <c@d>" → ["<a@b>", "<c@d>"]
export function splitMessageIds(value: string | null | undefined): string[] {
  if (!value) return [];
  return value.match(/<[^<>\s]+>/g) ?? [];
}

export function normalizeMessageId(value: string | null | undefined) {
  const ids = splitMessageIds(value);
  return ids[0] ?? null;
}

function firstAddress(value: AddressObject | AddressObject[] | undefined): {
  address: string | null;
  name: string | null;
} {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  for (const group of list) {
    for (const entry of group.value) {
      if (entry.address) {
        return {
          address: entry.address.toLowerCase(),
          name: entry.name?.trim() || null,
        };
      }
    }
  }
  return { address: null, name: null };
}

function headerValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(headerValue).join(", ");
  if (value && typeof value === "object") {
    const record = value as { value?: unknown; text?: string };
    if (typeof record.text === "string") return record.text;
    if (typeof record.value === "string") {
      const params = (value as { params?: Record<string, string> }).params;
      const suffix = params
        ? Object.entries(params)
            .map(([k, v]) => `; ${k}=${v}`)
            .join("")
        : "";
      return `${record.value}${suffix}`;
    }
  }
  if (value instanceof Date) return value.toISOString();
  return String(value ?? "");
}

// Sirov RFC 822 izvor → InboundMessage (IMAP i Gmail format=raw)
export async function parseRawMessage(
  source: Buffer | string,
  providerId: string,
  gmailThreadId: string | null = null,
): Promise<InboundMessage | null> {
  const parsed = await simpleParser(source, {
    skipImageLinks: true,
    skipTextToHtml: true,
    skipTextLinks: true,
  });

  const from = firstAddress(parsed.from);
  if (!from.address) return null;

  const headers = new Map<string, string>();
  for (const [key, value] of parsed.headers) {
    headers.set(key.toLowerCase(), headerValue(value));
  }

  const references = Array.isArray(parsed.references)
    ? parsed.references
    : splitMessageIds(parsed.references);

  return {
    providerId,
    gmailThreadId,
    messageId: normalizeMessageId(parsed.messageId),
    inReplyTo: normalizeMessageId(parsed.inReplyTo),
    references,
    fromEmail: from.address,
    fromName: from.name,
    toEmail: firstAddress(parsed.to).address,
    subject: parsed.subject ?? null,
    date: parsed.date ?? new Date(),
    text: parsed.text?.slice(0, MAX_STORED_BODY_CHARS) ?? null,
    html:
      typeof parsed.html === "string"
        ? parsed.html.slice(0, MAX_STORED_BODY_CHARS)
        : null,
    headers,
  };
}

// Prvi deo odgovora, bez citirane istorije — za listu u Unibox-u
export function replySnippet(text: string | null, max = 240): string | null {
  if (!text) return null;

  const lines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith(">")) break;
    // "On Mon, … wrote:" / "Dana … je napisao:" / Outlook "From: …"
    if (
      /^(on|dana|am|le|el)\b.*(wrote|napisao|napisala|piše|schrieb|écrit|escribió):?$/i.test(
        trimmed,
      ) ||
      /^-{2,}\s*original message/i.test(trimmed) ||
      /^(from|od|šalje|sent):\s/i.test(trimmed)
    ) {
      break;
    }
    if (trimmed) lines.push(trimmed);
    if (lines.join(" ").length > max) break;
  }

  const snippet = lines.join(" ").replace(/\s+/g, " ").trim();
  return snippet ? snippet.slice(0, max) : null;
}
