import "server-only";

import { cookies } from "next/headers";

// Povezivanje Gmail-a iz aplikacije ide u Safariju koji ona otvori. Ova oznaka
// kaže povratnoj adresi da korisnika vrati u aplikaciju, a ne na sajt.
const IOS_COOKIE = "crhub_ios_gmail";

export async function markIosConnect() {
  (await cookies()).set(IOS_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
}

// Da li je povezivanje krenulo iz aplikacije; oznaka važi jednom
export async function takeIosConnect(): Promise<boolean> {
  const store = await cookies();
  if (!store.has(IOS_COOKIE)) return false;
  store.delete(IOS_COOKIE);
  return true;
}
