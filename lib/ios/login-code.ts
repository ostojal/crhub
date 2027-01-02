import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { decode, encode } from "next-auth/jwt";

// Google ne dozvoljava prijavu unutar aplikacije, pa se ona radi u Safariju, a
// aplikacija nazad dobija kratkotrajan kod. Kod sam po sebi ništa ne vredi: uz
// njega mora da stigne i tajna (verifier) čiji je otisak (challenge) poslat na
// početku, a nju zna samo aplikacija koja je prijavu i pokrenula (PKCE).

const SALT = "crhub-ios-login";
const MAX_AGE_SECONDS = 120;

// base64url SHA-256 otiska: tačno 43 znaka
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9_-]{43,128}$/;

export type LoginIdentity = {
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
};

type Payload = LoginIdentity & { challenge: string };

function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET nije podešen.");
  return value;
}

export function isChallenge(value: unknown): value is string {
  return typeof value === "string" && CHALLENGE.test(value);
}

export function createLoginCode(
  identity: LoginIdentity,
  challenge: string,
): Promise<string> {
  return encode<Payload>({
    token: { ...identity, challenge },
    secret: secret(),
    salt: SALT,
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function redeemLoginCode(
  code: unknown,
  verifier: unknown,
): Promise<LoginIdentity | null> {
  if (typeof code !== "string" || code.length > 4000) return null;
  if (typeof verifier !== "string" || !VERIFIER.test(verifier)) return null;

  let payload: Payload | null;
  try {
    payload = await decode<Payload>({
      token: code,
      secret: secret(),
      salt: SALT,
    });
  } catch {
    // Istekao ili izmenjen kod
    return null;
  }
  if (!payload || !isChallenge(payload.challenge) || !payload.email) {
    return null;
  }

  const received = createHash("sha256").update(verifier).digest("base64url");
  const matches = timingSafeEqual(
    Buffer.from(received),
    Buffer.from(payload.challenge),
  );
  if (!matches) return null;

  const { sub, email, name, picture } = payload;
  return { sub, email, name, picture };
}
