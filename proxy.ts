import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Stranice koje moraju da rade bez prijave: početna objašnjava čemu
// aplikacija služi, a politika privatnosti opisuje rad sa podacima —
// oboje traži Google pri verifikaciji OAuth aplikacije. Prijava je ovde da bi
// se do nje stiglo i sa isteklim kolačićem.
const PUBLIC_PATHS = ["/", "/privatnost", "/login"];

// Sesija veća od 4 KB se deli na više kolačića sa nastavkom .0, .1…
const SESSION_COOKIE = /^(__Secure-)?authjs\.session-token(\.\d+)?$/;

// Skripte se izvršavaju samo uz jednokratni nonce koji Next sam dodaje svojim
// skriptama, pa ubačen HTML ne može ništa da pokrene. Stilovi moraju da budu
// slobodni (inline stil u mejlovima), a slike i preuzimanje slika idu sa
// tuđih adresa jer se prikazuju i lepe mejlovi iz drugih klijenata.
function contentSecurityPolicy(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https:${isDev ? " http:" : ""}`,
    "font-src 'self' data:",
    `connect-src 'self' https:${isDev ? " http: ws:" : ""}`,
    "frame-src 'self'",
    // Service worker za push obaveštenja (public/sw.js)
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    // Prijava je forma koja preusmerava na Google
    "form-action 'self' https://accounts.google.com",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function proxy(request: NextRequest) {
  // Ovo je samo brza provera da kolačić postoji; da li je sesija ispravna
  // proverava stranica (lib/dal.ts). Zato se odavde ne preusmerava sa /login:
  // sa isteklim kolačićem korisnik nikad ne bi stigao do prijave.
  const hasSession = request.cookies
    .getAll()
    .some((cookie) => SESSION_COOKIE.test(cookie.name));

  if (!hasSession && !PUBLIC_PATHS.includes(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL("/login", request.nextUrl));
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce);

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
