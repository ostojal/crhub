import "server-only";

import {
  gmailFailureKind,
  type GmailErrorBody,
  type GmailFailureKind,
} from "./google";
import { parseRawMessage, type InboundMessage } from "./inbound";

// Čitanje sandučeta preko Gmail API-ja. Nalozi za kampanje imaju
// gmail.readonly (ceo sadržaj poruke); lični Gmail korisnika ima samo
// gmail.metadata (zaglavlja), što je dovoljno da se prepozna odgovor.

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export class GmailApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly kind: GmailFailureKind,
  ) {
    super(message);
    this.name = "GmailApiError";
  }
}

async function gmailGet<T>(accessToken: string, path: string): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20_000),
  });

  const data = (await response.json().catch(() => null)) as
    (T & { error?: GmailErrorBody }) | null;

  if (!response.ok || !data) {
    throw new GmailApiError(
      response.status,
      data?.error?.message ?? `Gmail API greška (HTTP ${response.status}).`,
      gmailFailureKind(response.status, data?.error),
    );
  }

  return data;
}

export type GmailListedMessage = { id: string; threadId: string };

const LIST_PAGE = 500;

// Sve poruke primljene posle datog trenutka, bez onih koje je nalog sam
// poslao, OD NAJSTARIJE ka najnovijoj. Čita se strana po strana: posle dužeg
// prekida ih ume da bude mnogo, a Gmail ih vraća od najnovije.
export async function listRecentMessages(
  accessToken: string,
  since: Date,
  max = 5000,
): Promise<GmailListedMessage[]> {
  const after = Math.floor(since.getTime() / 1000);
  const messages: GmailListedMessage[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      q: `after:${after} -from:me -in:chats -in:drafts`,
      maxResults: String(LIST_PAGE),
      includeSpamTrash: "false",
    });
    if (pageToken) params.set("pageToken", pageToken);

    const data = await gmailGet<{
      messages?: GmailListedMessage[];
      nextPageToken?: string;
    }>(accessToken, `/messages?${params.toString()}`);

    messages.push(...(data.messages ?? []));
    pageToken = data.nextPageToken;
  } while (pageToken && messages.length < max);

  return messages.reverse();
}

type GmailHeader = { name: string; value: string };

type GmailMetadataMessage = {
  id: string;
  threadId: string;
  internalDate?: string;
  snippet?: string;
  labelIds?: string[];
  payload?: { headers?: GmailHeader[] };
};

const METADATA_HEADERS = [
  "From",
  "To",
  "Subject",
  "Message-ID",
  "In-Reply-To",
  "References",
  "Auto-Submitted",
  "Content-Type",
  "X-Failed-Recipients",
];

function metadataParams(): string {
  const params = new URLSearchParams({ format: "metadata" });
  for (const header of METADATA_HEADERS) {
    params.append("metadataHeaders", header);
  }
  return params.toString();
}

export type GmailMessageMeta = {
  id: string;
  threadId: string;
  date: Date;
  snippet: string | null;
  labelIds: string[];
  headers: Map<string, string>;
};

function toMeta(message: GmailMetadataMessage): GmailMessageMeta {
  const headers = new Map<string, string>();
  for (const header of message.payload?.headers ?? []) {
    headers.set(header.name.toLowerCase(), header.value);
  }
  return {
    id: message.id,
    threadId: message.threadId,
    date: message.internalDate
      ? new Date(Number(message.internalDate))
      : new Date(),
    snippet: message.snippet ?? null,
    labelIds: message.labelIds ?? [],
    headers,
  };
}

export async function getMessageMeta(
  accessToken: string,
  id: string,
): Promise<GmailMessageMeta> {
  const data = await gmailGet<GmailMetadataMessage>(
    accessToken,
    `/messages/${encodeURIComponent(id)}?${metadataParams()}`,
  );
  return toMeta(data);
}

// Cela poruka (traži gmail.readonly)
export async function getFullMessage(
  accessToken: string,
  id: string,
): Promise<InboundMessage | null> {
  const data = await gmailGet<{ id: string; threadId: string; raw?: string }>(
    accessToken,
    `/messages/${encodeURIComponent(id)}?format=raw`,
  );
  if (!data.raw) return null;

  return parseRawMessage(
    Buffer.from(data.raw, "base64url"),
    data.id,
    data.threadId,
  ).catch(() => null);
}

// Sve poruke jedne niti, samo zaglavlja (radi i sa gmail.metadata)
export async function getThreadMeta(
  accessToken: string,
  threadId: string,
): Promise<GmailMessageMeta[]> {
  const data = await gmailGet<{ messages?: GmailMetadataMessage[] }>(
    accessToken,
    `/threads/${encodeURIComponent(threadId)}?${metadataParams()}`,
  );
  return (data.messages ?? []).map(toMeta);
}

// "Ime Prezime <a@b.rs>" → { email, name }
export function parseAddressHeader(value: string | undefined): {
  email: string | null;
  name: string | null;
} {
  if (!value) return { email: null, name: null };
  const angle = /^\s*"?([^"<]*?)"?\s*<([^<>\s]+@[^<>\s]+)>/.exec(value);
  if (angle) {
    return { email: angle[2].toLowerCase(), name: angle[1].trim() || null };
  }
  const bare = /([^\s<>",;]+@[^\s<>",;]+)/.exec(value);
  return { email: bare ? bare[1].toLowerCase() : null, name: null };
}
