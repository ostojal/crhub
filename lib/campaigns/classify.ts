// Prepoznavanje automatskih odgovora i obaveštenja o neisporučenim mejlovima.
// Čiste funkcije bez pristupa bazi — lako se proveravaju.

export type MessageSignals = {
  fromEmail: string;
  subject: string | null;
  // Zaglavlja malim slovima
  headers: Map<string, string>;
  text: string | null;
};

const BOUNCE_SENDERS = /^(mailer-daemon|postmaster|mail-daemon|mailerdaemon)@/i;

const BOUNCE_SUBJECT =
  /(undeliver|undelivered mail|delivery status notification|delivery (has )?failed|failure notice|returned mail|mail delivery (failed|subsystem)|delivery failure|nedostavljiv|neisporu|nije isporu|zurückgeschickt|non remis)/i;

const AUTO_REPLY_SUBJECT =
  /^\s*(automatic reply|auto[- ]?reply|autoreply|auto[- ]?response|out of (the )?office|ooo\b|away from|odsutan|odsutna|automatski odgovor|van kancelarije|na odmoru|abwesenheit|automatische antwort|réponse automatique|respuesta automática|risposta automatica)/i;

export function isBounce(message: MessageSignals): boolean {
  if (BOUNCE_SENDERS.test(message.fromEmail)) return true;

  const contentType = message.headers.get("content-type") ?? "";
  if (
    /multipart\/report/i.test(contentType) &&
    /delivery-status/i.test(contentType)
  ) {
    return true;
  }

  return (
    !!message.headers.get("x-failed-recipients") ||
    (BOUNCE_SUBJECT.test(message.subject ?? "") &&
      /(postmaster|daemon|mail delivery|system administrator)/i.test(
        message.fromEmail + " " + (message.text ?? "").slice(0, 500),
      ))
  );
}

// Šta obaveštenje o isporuci stvarno znači:
//   delayed — server još pokušava, mejl može da stigne → ne radi se ništa
//   hard    — adresa ne postoji ili ne prima poštu → adresa se blokira
//   soft    — ovaj mejl nije stigao, ali adresa može da bude ispravna (puno
//             sanduče, prevelika poruka, filter za spam) → ne blokira se
export type BounceSeverity = "delayed" | "soft" | "hard";

const DELAY_TEXT =
  /delivery (incomplete|is delayed|has been delayed|temporarily)|delivery status notification \(delay\)|temporary problem delivering|will (be retried|retry|keep trying|continue to try)|still (being retried|trying)|(message|delivery).{0,40}delayed|warning: (message|could not send)|not yet been delivered|isporuka kasni|još uvek pokušava/i;

const HARD_TEXT =
  /address (not found|couldn['’]t be found|could not be found)|couldn['’]t be found|does ?n[o'’]t exist|does not exist|no such (user|mailbox|recipient|address)|user unknown|unknown (user|recipient)|recipient (address )?rejected|invalid (recipient|mailbox)|mailbox (unavailable|not found)|unable to receive mail|domain .{0,60}(not found|couldn['’]t be found)|host or domain name not found|account (has been |is )?(disabled|inactive|closed)|adresa nije pronađena|ne postoji/i;

export function bounceSeverity(message: MessageSignals): BounceSeverity {
  const text = message.text ?? "";

  // Standardna polja obaveštenja (RFC 3464) imaju prednost nad tekstom
  const action = /^\s*action:\s*([a-z]+)/im.exec(text)?.[1]?.toLowerCase();
  if (action === "delayed") return "delayed";

  const status = /^\s*status:\s*([245])\.(\d{1,3})\.(\d{1,3})/im.exec(text);
  const smtp =
    status ??
    /\b(?:diagnostic-code:[^\n]*?|\b[45]\d\d[ -])([45])\.(\d{1,3})\.(\d{1,3})\b/i.exec(
      text,
    );

  if (action !== "failed") {
    const looksDelayed =
      DELAY_TEXT.test(message.subject ?? "") ||
      DELAY_TEXT.test(text.slice(0, 4000));
    if (looksDelayed || (smtp && smtp[1] === "4")) return "delayed";
  }

  if (smtp && smtp[1] === "5") {
    const [subject, detail] = [smtp[2], smtp[3]];
    if (subject === "1") return "hard";
    if (subject === "2" && detail === "1") return "hard";
    // 5.4.x: do domena se ne može doći; 5.0.0 ne kaže ništa — gleda se tekst
    if (subject !== "4" && subject !== "0") return "soft";
  }

  return HARD_TEXT.test(text) || HARD_TEXT.test(message.subject ?? "")
    ? "hard"
    : "soft";
}

export function isAutoReply(message: MessageSignals): boolean {
  const autoSubmitted = message.headers.get("auto-submitted")?.toLowerCase();
  if (autoSubmitted && autoSubmitted !== "no") return true;

  if (
    message.headers.has("x-autoreply") ||
    message.headers.has("x-autorespond") ||
    message.headers.has("x-autoresponse")
  ) {
    return true;
  }

  const precedence = message.headers.get("precedence")?.toLowerCase() ?? "";
  if (precedence === "auto_reply") return true;

  return AUTO_REPLY_SUBJECT.test(message.subject ?? "");
}

const EMAIL_IN_TEXT = /[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

// Adrese kojima mejl nije isporučen, koliko se mogu pročitati iz obaveštenja
export function bouncedRecipients(message: MessageSignals): string[] {
  const found = new Set<string>();

  for (const value of (message.headers.get("x-failed-recipients") ?? "").split(
    ",",
  )) {
    const email = value.trim().toLowerCase();
    if (email.includes("@")) found.add(email);
  }

  const text = message.text ?? "";
  for (const match of text.matchAll(
    /(?:final|original)-recipient:\s*rfc822;\s*<?([^\s<>;]+@[^\s<>;]+)>?/gi,
  )) {
    found.add(match[1].toLowerCase());
  }

  return [...found];
}

// Sve adrese pomenute u tekstu obaveštenja — rezervni način da se nađe
// primalac kad obaveštenje nema standardna polja
export function emailsInText(text: string | null): string[] {
  if (!text) return [];
  return [
    ...new Set(
      [...text.matchAll(EMAIL_IN_TEXT)].map((m) => m[0].toLowerCase()),
    ),
  ];
}

// Message-ID originalnog mejla, ako je obaveštenje citiralo njegova zaglavlja
export function bouncedMessageIds(text: string | null): string[] {
  if (!text) return [];
  return [
    ...new Set(
      [...text.matchAll(/message-id:\s*(<[^<>\s]+>)/gi)].map((m) => m[1]),
    ),
  ];
}
