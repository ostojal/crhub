import "server-only";

import { headers } from "next/headers";

// Aplikacija za iPhone (ios/) prikazuje iste strane, ali zaglavlje i donju
// traku crta sama. Prepoznaje se po ovoj oznaci u User-Agent-u; služi samo za
// izgled, nikad za pristup.
const APP_MARK = /\bCRHubiOS\//;

export async function isIosApp(): Promise<boolean> {
  return APP_MARK.test((await headers()).get("user-agent") ?? "");
}
