import "server-only";

import { headers } from "next/headers";

// Aplikacija za iPhone (ios/) se prepoznaje po ovoj oznaci u User-Agent-u.
// Služi samo za ono što ona drugačije prikazuje, nikad za pristup.
const APP_MARK = /\bCRHubiOS\//;

export async function isIosApp(): Promise<boolean> {
  return APP_MARK.test((await headers()).get("user-agent") ?? "");
}
