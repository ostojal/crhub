import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Praćenje otvaranja (nevidljiva slika), klikova (preusmeravanje preko
// aplikacije) i link za odjavu. Sve tri adrese nose nasumičan token mejla,
// pa se iz adrese ne može pogoditi ni mejl ni primalac.

export function appUrl(): string {
  const base = process.env.APP_URL?.replace(/\/+$/, "");
  if (!base) throw new Error("APP_URL nije podešen.");
  return base;
}

export function newTrackingToken(): string {
  return randomBytes(18).toString("base64url");
}

export function isTrackingToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{16,64}$/.test(value);
}

function signingKey(): Buffer {
  const secret =
    process.env.TRACKING_SECRET ??
    process.env.GOOGLE_TOKEN_ENC_KEY ??
    process.env.CRON_SECRET;
  if (!secret) throw new Error("Nedostaje tajna za potpis linkova.");
  return createHmac("sha256", secret).update("crhub-click-tracking").digest();
}

// Potpis sprečava da se /api/t/c koristi kao otvoreno preusmeravanje na
// proizvoljnu adresu
function sign(token: string, url: string): string {
  return createHmac("sha256", signingKey())
    .update(`${token}\n${url}`)
    .digest()
    .subarray(0, 16)
    .toString("base64url");
}

export function verifyClick(token: string, url: string, signature: string) {
  const expected = Buffer.from(sign(token, url));
  const received = Buffer.from(signature);
  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}

export function openPixelUrl(token: string): string {
  return `${appUrl()}/api/t/o/${token}`;
}

export function unsubscribeUrl(token: string): string {
  return `${appUrl()}/api/unsubscribe/${token}`;
}

export function clickUrl(token: string, url: string): string {
  const params = new URLSearchParams({ u: url, s: sign(token, url) });
  return `${appUrl()}/api/t/c/${token}?${params.toString()}`;
}

// Svi http(s) linkovi u telu idu preko aplikacije
export function rewriteLinks(html: string, token: string): string {
  return html.replace(
    /(<a\b[^>]*\bhref\s*=\s*)(["'])(https?:\/\/[^"']+)\2/gi,
    (_, prefix: string, quote: string, url: string) => {
      const decoded = url.replace(/&amp;/g, "&");
      return `${prefix}${quote}${clickUrl(token, decoded).replace(/&/g, "&amp;")}${quote}`;
    },
  );
}

export function openPixelHtml(token: string): string {
  return `<img src="${openPixelUrl(token)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0" />`;
}
