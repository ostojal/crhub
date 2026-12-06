import "server-only";

import nodemailer from "nodemailer";

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
};

// Zašto slanje nije uspelo, jer od toga zavisi šta dalje:
//   auth       — pogrešna lozinka / ukinut pristup → nalog se gasi
//   recipient  — server je odbio adresu primaoca → lead je neisporučiv
//   temporary  — mreža, 4xx, limit provajdera → pokušava se kasnije
//   other      — trajna greška koja nije vezana za primaoca
export type SendFailureKind = "auth" | "recipient" | "temporary" | "other";

export type ProviderSendResult =
  | {
      ok: true;
      // RFC Message-ID koji je primalac dobio
      messageId: string | null;
      threadId: string | null;
      // Gmail-ov interni id poruke (samo Gmail nalozi)
      providerMessageId?: string | null;
    }
  | { ok: false; kind: SendFailureKind; error: string };

function transport(config: SmtpConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    // Na portu 587 (secure=false) se zahteva STARTTLS — lozinka nikad ne ide
    // nešifrovano
    requireTLS: !config.secure,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
}

type SmtpError = Error & {
  code?: string;
  responseCode?: number;
  response?: string;
  command?: string;
};

function describe(error: SmtpError): string {
  const text = error.response ?? error.message ?? "Nepoznata SMTP greška.";
  return text.slice(0, 400);
}

export function classifySmtpError(error: unknown): {
  kind: SendFailureKind;
  error: string;
} {
  const err = (error ?? {}) as SmtpError;
  const message = describe(err);

  if (err.code === "EAUTH" || err.responseCode === 535) {
    return { kind: "auth", error: `Prijava na SMTP nije uspela: ${message}` };
  }

  const code = err.responseCode ?? 0;
  if (code >= 500) {
    // Odbijen primalac (RCPT TO) ili poruka zbog nepostojeće adrese
    if (
      err.code === "EENVELOPE" ||
      err.command === "RCPT TO" ||
      /user unknown|no such user|does not exist|mailbox unavailable|recipient (address )?rejected|invalid recipient|address rejected|unknown user|nepostoje/i.test(
        message,
      )
    ) {
      return { kind: "recipient", error: message };
    }
    return { kind: "other", error: message };
  }

  return { kind: "temporary", error: message };
}

export async function verifySmtp(
  config: SmtpConfig,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = transport(config);
  try {
    await t.verify();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: classifySmtpError(error).error };
  } finally {
    t.close();
  }
}

export async function sendSmtpRaw(
  config: SmtpConfig,
  envelope: { from: string; to: string[] },
  raw: string,
  messageId: string | null,
): Promise<ProviderSendResult> {
  const t = transport(config);
  try {
    const info = await t.sendMail({ envelope, raw });

    // Jedini primalac odbijen bez izuzetka (neki serveri tako javljaju)
    if (info.rejected.length > 0 && info.accepted.length === 0) {
      return {
        ok: false,
        kind: "recipient",
        error: `Server je odbio adresu ${String(info.rejected[0])}.`,
      };
    }

    return { ok: true, messageId, threadId: null };
  } catch (error) {
    return { ok: false, ...classifySmtpError(error) };
  } finally {
    t.close();
  }
}
