import "server-only";

import { ImapFlow, type FetchMessageObject } from "imapflow";
import {
  parseRawMessage,
  splitMessageIds,
  type InboundMessage,
} from "./inbound";

export type ImapConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
};

function client(config: ImapConfig): ImapFlow {
  const imap = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    logger: false,
    // Cron radi u kratkim serijama — nema smisla držati vezu otvorenom
    disableAutoIdle: true,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  // Prekid veze se javlja i kao "error" događaj. Bez slušaoca Node na njemu
  // ruši ceo proces, pa jedan loš server obori slanje sa svih naloga. Sama
  // greška stiže i kroz komandu koja je u toku (try/catch kod pozivaoca).
  imap.on("error", (error: Error) => {
    console.error(`[imap] ${config.host}: ${error.message}`);
  });
  return imap;
}

function describe(error: unknown): string {
  const err = (error ?? {}) as {
    message?: string;
    responseText?: string;
    authenticationFailed?: boolean;
  };
  if (err.authenticationFailed) {
    return "Prijava na IMAP nije uspela (pogrešno korisničko ime ili lozinka).";
  }
  return (err.responseText ?? err.message ?? "Nepoznata IMAP greška.").slice(
    0,
    400,
  );
}

export function isImapAuthError(error: unknown): boolean {
  return !!(error as { authenticationFailed?: boolean })?.authenticationFailed;
}

export async function verifyImap(
  config: ImapConfig,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const imap = client(config);
  try {
    await imap.connect();
    await imap.mailboxOpen("INBOX", { readOnly: true });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: describe(error) };
  } finally {
    await imap.logout().catch(() => imap.close());
  }
}

// Zaglavlja nove poruke, pre nego što se skine ceo sadržaj
export type ImapHeaderInfo = {
  uid: number;
  fromEmail: string | null;
  subject: string | null;
  inReplyTo: string | null;
  references: string[];
  messageId: string | null;
};

export type ImapSyncState = {
  uidValidity: number | null;
  lastUid: number | null;
};

export type ImapSyncResult = {
  state: { uidValidity: number; lastUid: number };
  messages: InboundMessage[];
};

const MAX_NEW_PER_SYNC = 300;
const MAX_SOURCE_BYTES = 512 * 1024;

function headerText(headers: Buffer | undefined, name: string): string | null {
  if (!headers) return null;
  const text = headers.toString("utf8").replace(/\r?\n[ \t]+/g, " ");
  const match = new RegExp(`^${name}:\\s*(.*)$`, "im").exec(text);
  return match ? match[1].trim() : null;
}

function toHeaderInfo(message: FetchMessageObject): ImapHeaderInfo {
  const envelope = message.envelope;
  return {
    uid: message.uid,
    fromEmail: envelope?.from?.[0]?.address?.toLowerCase() ?? null,
    subject: envelope?.subject ?? null,
    inReplyTo: splitMessageIds(envelope?.inReplyTo)[0] ?? null,
    references: splitMessageIds(headerText(message.headers, "references")),
    messageId: splitMessageIds(envelope?.messageId)[0] ?? null,
  };
}

// Nove poruke u INBOX-u od poslednjeg čitanja. `isRelevant` odlučuje na
// osnovu zaglavlja koje poruke vredi skinuti celе (odgovori i obaveštenja o
// neisporučenim mejlovima) — ostatak sandučeta se ne čita.
export async function syncImapInbox(
  config: ImapConfig,
  previous: ImapSyncState,
  firstSyncSince: Date,
  isRelevant: (info: ImapHeaderInfo) => boolean,
): Promise<ImapSyncResult> {
  const imap = client(config);
  await imap.connect();

  try {
    const mailbox = await imap.mailboxOpen("INBOX", { readOnly: true });
    const uidValidity = Number(mailbox.uidValidity);
    const fresh =
      previous.uidValidity === null ||
      previous.lastUid === null ||
      previous.uidValidity !== uidValidity;

    let uids: number[];
    if (fresh) {
      // Prvo čitanje (ili je server prenumerisao poruke): samo skorašnje
      const found = await imap.search({ since: firstSyncSince }, { uid: true });
      uids = Array.isArray(found) ? found : [];
    } else if (mailbox.uidNext - 1 > (previous.lastUid ?? 0)) {
      const found = await imap.search(
        { uid: `${(previous.lastUid ?? 0) + 1}:*` },
        { uid: true },
      );
      uids = (Array.isArray(found) ? found : []).filter(
        (uid) => uid > (previous.lastUid ?? 0),
      );
    } else {
      uids = [];
    }

    uids.sort((a, b) => a - b);
    // Ako je stiglo previše odjednom, ostatak ide u sledećem krugu
    const batch = uids.slice(0, MAX_NEW_PER_SYNC);
    const lastUid =
      batch.length > 0
        ? batch[batch.length - 1]
        : fresh
          ? Math.max(mailbox.uidNext - 1, 0)
          : (previous.lastUid ?? 0);

    const relevant: number[] = [];
    if (batch.length > 0) {
      for await (const message of imap.fetch(
        batch,
        { uid: true, envelope: true, headers: ["references"] },
        { uid: true },
      )) {
        if (isRelevant(toHeaderInfo(message))) relevant.push(message.uid);
      }
    }

    const messages: InboundMessage[] = [];
    for (const uid of relevant) {
      const message = await imap.fetchOne(
        String(uid),
        { uid: true, source: { maxLength: MAX_SOURCE_BYTES } },
        { uid: true },
      );
      if (!message || !message.source) continue;

      const parsed = await parseRawMessage(
        message.source,
        `${uidValidity}:${uid}`,
      ).catch(() => null);
      if (parsed) messages.push(parsed);
    }

    return { state: { uidValidity, lastUid }, messages };
  } finally {
    await imap.logout().catch(() => imap.close());
  }
}

export { describe as describeImapError };

// Uobičajeni nazivi foldera za poslate poruke kad server ne označava
// folder kao \\Sent
const SENT_NAMES = new Set([
  "sent",
  "sent items",
  "sent messages",
  "sent mail",
  "inbox.sent",
  "inbox/sent",
  "poslato",
  "poslate poruke",
]);

// Kopija poslatog mejla u folder "Poslato". SMTP to sam ne radi (osim
// Gmail-a i Microsoft 365), pa bez ovoga u sopstvenom webmail-u odgovor
// stoji bez originalnog mejla. Najbolji pokušaj: neuspeh ne ruši slanje.
export async function appendToSent(
  config: ImapConfig,
  raw: string,
): Promise<boolean> {
  const imap = client(config);
  try {
    await imap.connect();
    const boxes = await imap.list();
    const sent =
      boxes.find((box) => box.specialUse === "\\Sent") ??
      boxes.find(
        (box) =>
          SENT_NAMES.has(box.path.toLowerCase()) ||
          SENT_NAMES.has(box.name.toLowerCase()),
      );
    if (!sent) return false;
    await imap.append(sent.path, raw, ["\\Seen"], new Date());
    return true;
  } catch {
    return false;
  } finally {
    await imap.logout().catch(() => imap.close());
  }
}
