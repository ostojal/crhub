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
//   rate       — provajder trenutno ograničava slanje → nalog pravi pauzu,
//                a lead čeka i ne gubi pokušaj
//   unknown    — veza je pukla dok je poruka već išla ka serveru: možda je i
//                stigla, pa se ne šalje ponovo automatski
//   temporary  — mreža, 4xx → pokušava se kasnije
//   other      — trajna greška koja nije vezana za primaoca
export type SendFailureKind =
  "auth" | "recipient" | "rate" | "temporary" | "unknown" | "other";

export type ProviderSendResult =
  | {
      ok: true;
      // RFC Message-ID koji je primalac dobio
      messageId: string | null;
      threadId: string | null;
      // Gmail-ov interni id poruke (samo Gmail nalozi)
      providerMessageId?: string | null;
    }
  | {
      ok: false;
      kind: SendFailureKind;
      error: string;
      // Do kada provajder traži pauzu, ako je to rekao (samo "rate")
      retryAt?: string | null;
      // Ne radi server naloga, a ne samo ovaj mejl: čeka ceo nalog, a lead ne
      // gubi pokušaj (samo "temporary")
      outage?: boolean;
    };

function transport(config: SmtpConfig, onCommand?: (command: string) => void) {
  const log = (_entry: unknown, message: unknown) =>
    onCommand?.(String(message ?? ""));
  return nodemailer.createTransport({
    // Jedini način da se sazna dokle je razgovor sa serverom stigao: greške
    // prekida veze nose istu oznaku u svim fazama
    ...(onCommand
      ? {
          transactionLog: true,
          logger: {
            level: () => {},
            trace: log,
            debug: log,
            info: log,
            warn: log,
            error: log,
            fatal: log,
          },
        }
      : {}),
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

export const UNKNOWN_OUTCOME =
  "Veza je pukla usred slanja, pa nije sigurno da li je mejl otišao. Proveri „Poslato” u sandučetu pre ponovnog slanja.";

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
  outage?: boolean;
} {
  const err = (error ?? {}) as SmtpError;
  const message = describe(err);

  if (err.code === "EAUTH" || err.responseCode === 535) {
    return { kind: "auth", error: `Prijava na SMTP nije uspela: ${message}` };
  }

  // Dnevna kvota i broj poruka na sat ne govore ništa o adresi primaoca, iako
  // ih serveri javljaju baš u odgovoru na RCPT TO
  if (SMTP_RATE.test(message) && !/\bsize\b/i.test(message)) {
    return { kind: "rate", error: message };
  }

  const code = err.responseCode ?? 0;
  if (code >= 500) {
    // Prošireni kod (RFC 3463) je jedini pouzdan: 5.1.x = loša adresa,
    // 5.2.1 = ugašeno sanduče, 5.7.x = politika (npr. pošiljalac na crnoj
    // listi) — ova poslednja nije greška primaoca
    const enhanced = /\b5\.(\d{1,3})\.(\d{1,3})\b/.exec(message);
    if (enhanced) {
      const isRecipient =
        enhanced[1] === "1" || (enhanced[1] === "2" && enhanced[2] === "1");
      return { kind: isRecipient ? "recipient" : "other", error: message };
    }
    return {
      kind:
        UNKNOWN_RECIPIENT.test(message) && !SMTP_POLICY.test(message)
          ? "recipient"
          : "other",
      error: message,
    };
  }

  // Bez SMTP odgovora server nije ni dostupan; 421 = gasi se ili je preopterećen
  return {
    kind: "temporary",
    error: message,
    outage: code === 0 || code === 421,
  };
}

const SMTP_RATE =
  /\b[45]\.4\.5\b|\b4\.7\.(28|0)\b.*(rate|limit|unusual)|(daily|hourly|sending|user|message|rate).{0,30}(limit|quota).{0,20}(exceed|reached)|(exceed|reached).{0,40}(sending|daily|hourly|message|rate).{0,12}(limit|quota)|too many (messages|emails|recipients|connections|login)|rate[- ]limit|throttl/i;

const SMTP_POLICY =
  /spam|blacklist|blocklist|blocked|reputation|policy|relay|not permitted|denied by|dmarc|spf/i;

const UNKNOWN_RECIPIENT =
  /user unknown|no such (user|recipient|mailbox)|does not exist|doesn't exist|mailbox (unavailable|not found)|recipient (address )?rejected|recipient not found|invalid recipient|address rejected|unknown (user|recipient)|account (is )?(disabled|inactive)|nepostoje/i;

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
  let dataStarted = false;
  const t = transport(config, (command) => {
    if (command === "DATA") dataStarted = true;
  });
  try {
    const info = await t.sendMail({ envelope, raw });

    // Jedini primalac odbijen bez izuzetka (neki serveri tako javljaju)
    if (info.rejected.length > 0 && info.accepted.length === 0) {
      const reason = (info as { rejectedErrors?: unknown[] })
        .rejectedErrors?.[0];
      if (reason) return { ok: false, ...classifySmtpError(reason) };
      return {
        ok: false,
        kind: "other",
        error: `Server je odbio adresu ${String(info.rejected[0])}.`,
      };
    }

    return { ok: true, messageId, threadId: null };
  } catch (error) {
    if (dataStarted && !(error as SmtpError).responseCode) {
      return { ok: false, kind: "unknown", error: UNKNOWN_OUTCOME };
    }
    return { ok: false, ...classifySmtpError(error) };
  } finally {
    t.close();
  }
}
