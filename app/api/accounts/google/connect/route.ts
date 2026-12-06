import { getCurrentUser } from "@/lib/dal";
import {
  buildAccountAuthUrl,
  OAUTH_ACCOUNT_STATE_COOKIE,
} from "@/lib/email/google";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Povezivanje Gmail naloga za kampanje (bilo koji Google nalog). Callback je
// isti kao za lični Gmail (/api/google/callback), pa u Google Cloud-u ne treba
// novi redirect URI — tok se prepoznaje po kolačiću.
export async function GET(request: NextRequest) {
  const me = await getCurrentUser();
  if (!me || me.role !== "admin") {
    return NextResponse.redirect(new URL("/login", request.nextUrl));
  }

  const state = randomBytes(32).toString("hex");

  const cookieStore = await cookies();
  cookieStore.set(OAUTH_ACCOUNT_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });

  return NextResponse.redirect(buildAccountAuthUrl({ state }));
}
