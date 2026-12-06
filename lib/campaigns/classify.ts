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
