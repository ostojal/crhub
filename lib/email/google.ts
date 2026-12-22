import "server-only";

// Direktni pozivi Google OAuth i Gmail REST endpointa — potrebno je svega
// nekoliko poziva (razmena koda, obnova tokena, slanje, zaglavlja poslatog
// mejla), pa nema razloga za googleapis paket od nekoliko megabajta.

export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
// Samo zaglavlja, bez sadržaja mejlova. Treba za follow up kao odgovor: Gmail
// pri slanju zamenjuje Message-ID svojim, pa se pravi Message-ID originala
// (za In-Reply-To/References) može samo pročitati. Nije obavezna — bez nje
// follow up i dalje ide u istu nit kod pošiljaoca, a kod primaoca po naslovu.
export const GMAIL_METADATA_SCOPE =
  "https://www.googleapis.com/auth/gmail.metadata";

// Čitanje sandučeta — potrebno nalozima za kampanje da bi aplikacija videla
// odgovore (Unibox) i zaustavila follow up-ove. Traži se samo pri povezivanju
// naloga za kampanje, ne i za lični Gmail u kompozeru.
export const GMAIL_READONLY_SCOPE =
  "https://www.googleapis.com/auth/gmail.readonly";

// CSRF zaštita OAuth toka: state se upisuje u cookie pri kretanju i
// upoređuje u callback-u
export const OAUTH_STATE_COOKIE = "gmail_oauth_state";
// Povezivanje naloga za kampanje ide kroz isti callback (isti redirect URI u
// Google Cloud-u), a prepoznaje se po ovom kolačiću
export const OAUTH_ACCOUNT_STATE_COOKIE = "gmail_account_oauth_state";

// Zahtev koji visi ne sme da potroši ceo rok cron funkcije (60 s)
const SEND_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 15_000;

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
// Upload endpoint prima sirov MIME (do 35MB) umesto base64url zapisa u JSON-u:
// uploadType=media za samu poruku, multipart kad uz nju ide i threadId
const GMAIL_SEND_ENDPOINT =
  "https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send";
const GMAIL_MESSAGES_ENDPOINT =
  "https://gmail.googleapis.com/gmail/v1/users/me/messages";

export class GoogleAuthError extends Error {
  constructor(
    readonly code: "invalid_grant" | "other",
    message: string,
  ) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

// Mora se poklapati sa Authorized redirect URI u Google Cloud konzoli
export function googleRedirectUri(): string {
  const base = process.env.APP_URL?.replace(/\/+$/, "");
  if (!base) throw new Error("APP_URL nije podešen.");
  return `${base}/api/google/callback`;
}

function clientCredentials() {
  const id = process.env.AUTH_GOOGLE_ID;
  const secret = process.env.AUTH_GOOGLE_SECRET;
  if (!id || !secret) {
    throw new Error("AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET nisu podešeni.");
  }
  return { id, secret };
}

// access_type=offline + prompt=consent garantuju refresh token pri svakom
// povezivanju (bez toga Google ga vraća samo prvi put)
export function buildAuthUrl({
  state,
  loginHint,
}: {
  state: string;
  loginHint: string;
}): string {
  const params = new URLSearchParams({
    client_id: clientCredentials().id,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: `openid email ${GMAIL_SEND_SCOPE} ${GMAIL_METADATA_SCOPE}`,
    // Već odobrene dozvole ostaju, pa ponovno povezivanje samo dodaje novu
    include_granted_scopes: "true",
    access_type: "offline",
    prompt: "consent",
    state,
    login_hint: loginHint,
  });

  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

// Nalog za kampanje: bilo koji Google nalog (ne mora biti nalog kojim je
// korisnik prijavljen), sa dozvolom za slanje i čitanje
export function buildAccountAuthUrl({ state }: { state: string }): string {
  const params = new URLSearchParams({
    client_id: clientCredentials().id,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: `openid email profile ${GMAIL_SEND_SCOPE} ${GMAIL_READONLY_SCOPE}`,
    access_type: "offline",
    prompt: "consent select_account",
    state,
  });

  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
};

// id_token stiže direktno sa Google token endpointa preko TLS-a, pa je
// dovoljno pročitati payload (potpis proverava sam kanal)
function readIdTokenEmail(idToken: string | undefined): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;

  try {
    const json = Buffer.from(payload, "base64url").toString("utf8");
    const claims = JSON.parse(json) as { email?: string };
    return claims.email?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

function readIdTokenName(idToken: string | undefined): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;

  try {
    const json = Buffer.from(payload, "base64url").toString("utf8");
    const claims = JSON.parse(json) as { name?: string };
    return claims.name?.trim() || null;
  } catch {
    return null;
  }
}

export type ExchangeResult =
  | {
      ok: true;
      refreshToken: string;
      googleEmail: string;
      googleName: string | null;
      scope: string;
    }
  | { ok: false; error: string };

export async function exchangeCode(code: string): Promise<ExchangeResult> {
  const { id, secret } = clientCredentials();

  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: id,
      client_secret: secret,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
    }),
  });

  const data = (await response.json().catch(() => ({}))) as TokenResponse;

  if (!response.ok) {
    return {
      ok: false,
      error: data.error_description ?? data.error ?? "Google je odbio zahtev.",
    };
  }

  if (!data.scope?.includes(GMAIL_SEND_SCOPE)) {
    return {
      ok: false,
      error: "Dozvola za slanje mejlova nije odobrena.",
    };
  }

  if (!data.refresh_token) {
    return {
      ok: false,
      error: "Google nije vratio refresh token. Pokušaj ponovo.",
    };
  }

  const googleEmail = readIdTokenEmail(data.id_token);
  if (!googleEmail) {
    return { ok: false, error: "Google nije vratio email adresu naloga." };
  }

  return {
    ok: true,
    refreshToken: data.refresh_token,
    googleEmail,
    googleName: readIdTokenName(data.id_token),
    scope: data.scope ?? "",
  };
}

// Access token živi sat vremena, pa se ne čuva — pravi se pred svako slanje
export async function mintAccessToken(refreshToken: string): Promise<string> {
  const { id, secret } = clientCredentials();

  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: id,
      client_secret: secret,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const data = (await response.json().catch(() => ({}))) as TokenResponse;

  if (!response.ok || !data.access_token) {
    // invalid_grant = korisnik je opozvao pristup ili je token istekao
    // (Testing mod u Google Cloud-u gasi refresh tokene posle 7 dana)
    throw new GoogleAuthError(
      data.error === "invalid_grant" ? "invalid_grant" : "other",
      data.error_description ?? data.error ?? "Neuspešna obnova Gmail tokena.",
    );
  }

  return data.access_token;
}

export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  await fetch(REVOKE_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: refreshToken }),
  }).catch(() => {
    // Best effort: red u bazi se briše bez obzira na odgovor Google-a
  });
}

// Zašto je Gmail odbio zahtev. HTTP kod nije dovoljan: 403 znači i "nemaš
// dozvolu" i "previše zahteva", a to traži sasvim različit odgovor.
export type GmailFailureKind =
  "auth" | "rate" | "temporary" | "recipient" | "other";

export type GmailErrorBody = {
  message?: string;
  status?: string;
  errors?: { reason?: string; message?: string }[];
};

const RATE_REASONS =
  /^(rateLimitExceeded|userRateLimitExceeded|dailyLimitExceeded|quotaExceeded|limitExceeded|RESOURCE_EXHAUSTED)$/i;
const AUTH_REASONS =
  /^(authError|insufficientPermissions|invalidCredentials|forbidden|failedPrecondition|UNAUTHENTICATED|PERMISSION_DENIED)$/i;

export function gmailFailureKind(
  status: number,
  error: GmailErrorBody | undefined,
): GmailFailureKind {
  const reasons = [
    ...(error?.errors ?? []).map((e) => e.reason ?? ""),
    error?.status ?? "",
  ];
  const message = error?.message ?? "";

  if (
    status === 429 ||
    reasons.some((reason) => RATE_REASONS.test(reason)) ||
    /rate limit|quota|too many (requests|concurrent)/i.test(message)
  ) {
    return "rate";
  }
  if (status >= 500) return "temporary";
  if (status === 401) return "auth";
  if (/invalid to header|recipient address/i.test(message)) return "recipient";
  if (status === 403) {
    return reasons.some((reason) => AUTH_REASONS.test(reason)) ||
      /permission|scope|credential|not enabled/i.test(message)
      ? "auth"
      : "other";
  }
  return "other";
}

// Gmail uz ograničenje slanja često kaže i do kada traje: "User-rate limit
// exceeded.  Retry after 2026-12-22T10:15:00.000Z"
export function gmailRetryAfter(
  response: Response,
  error: GmailErrorBody | undefined,
): string | null {
  const header = Number(response.headers.get("retry-after"));
  if (Number.isFinite(header) && header > 0) {
    return new Date(Date.now() + header * 1000).toISOString();
  }
  const match = /retry after (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/i.exec(
    error?.message ?? "",
  );
  const at = match ? new Date(match[1]) : null;
  return at && at.getTime() > Date.now() ? at.toISOString() : null;
}

// Zahtev nije ni stigao do Google-a (DNS, odbijena veza), pa je ponovno
// slanje bezbedno. Sve ostalo — prekid ili istek usred zahteva — može da
// znači i da je mejl otišao.
export function failedBeforeRequest(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string } } | null)?.cause;
  return /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT)$/.test(
    cause?.code ?? "",
  );
}

export type GmailSendResult =
  | { ok: true; messageId: string; threadId: string | null }
  | {
      ok: false;
      status: number;
      kind: GmailFailureKind;
      error: string;
      retryAt: string | null;
    };

async function postMessage(
  accessToken: string,
  rawMime: string,
  threadId: string | null,
): Promise<GmailSendResult> {
  let url = `${GMAIL_SEND_ENDPOINT}?uploadType=media`;
  let contentType = "message/rfc822";
  let body = rawMime;

  // threadId ne može u sirov MIME, pa ide kao JSON deo pored poruke
  if (threadId) {
    const boundary = `crhub_${Math.random().toString(36).slice(2)}`;
    url = `${GMAIL_SEND_ENDPOINT}?uploadType=multipart`;
    contentType = `multipart/related; boundary="${boundary}"`;
    body = [
      `--${boundary}`,
      "Content-Type: application/json; charset=UTF-8",
      "",
      JSON.stringify({ threadId }),
      `--${boundary}`,
      "Content-Type: message/rfc822",
      "",
      rawMime,
      `--${boundary}--`,
      "",
    ].join("\r\n");
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": contentType,
    },
    body,
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });

  const data = (await response.json().catch(() => ({}))) as {
    id?: string;
    threadId?: string;
    error?: GmailErrorBody;
  };

  if (!response.ok || !data.id) {
    return {
      ok: false,
      status: response.status,
      kind: gmailFailureKind(response.status, data.error),
      retryAt: gmailRetryAfter(response, data.error),
      error:
        data.error?.message ??
        `Gmail je odbio slanje (HTTP ${response.status}).`,
    };
  }

  return { ok: true, messageId: data.id, threadId: data.threadId ?? null };
}

export async function sendGmailMessage(
  accessToken: string,
  rawMime: string,
  threadId: string | null = null,
): Promise<GmailSendResult> {
  const result = await postMessage(accessToken, rawMime, threadId);

  // Nit više ne postoji (npr. original obrisan iz Poslatih) — Gmail odbija
  // ceo zahtev, pa mejl nije otišao i bezbedno ga je poslati van niti
  if (
    !result.ok &&
    threadId &&
    (result.status === 400 || result.status === 404)
  ) {
    return postMessage(accessToken, rawMime, null);
  }

  return result;
}

export type GmailThreadHeaders = {
  threadId: string;
  // Pravi Message-ID koji je primalac dobio
  messageId: string | null;
  references: string | null;
};

// Zaglavlja poslatog mejla, za nastavak niti. null kad nalog nije odobrio
// gmail.metadata (povezan pre ove izmene) ili mejl više ne postoji.
export async function getThreadHeaders(
  accessToken: string,
  gmailMessageId: string,
): Promise<GmailThreadHeaders | null> {
  const params = new URLSearchParams({ format: "metadata" });
  params.append("metadataHeaders", "Message-ID");
  params.append("metadataHeaders", "References");

  const response = await fetch(
    `${GMAIL_MESSAGES_ENDPOINT}/${encodeURIComponent(gmailMessageId)}?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  ).catch(() => null);

  if (!response?.ok) return null;

  const data = (await response.json().catch(() => null)) as {
    threadId?: string;
    payload?: { headers?: { name: string; value: string }[] };
  } | null;

  if (!data?.threadId) return null;

  // Ime zaglavlja nije uvek istog oblika (Message-ID / Message-Id)
  const header = (name: string) =>
    data.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ??
    null;

  return {
    threadId: data.threadId,
    messageId: header("message-id"),
    references: header("references"),
  };
}
