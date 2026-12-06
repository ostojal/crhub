import "server-only";

import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

// Cron je van sesije (poziva ga Supabase pg_cron), pa se autentifikuje tajnom
export function isCronAuthorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(request.headers.get("authorization") ?? "");

  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}
