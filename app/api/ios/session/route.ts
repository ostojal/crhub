import { IOS_PROVIDER, signIn } from "@/auth";
import type { NextRequest } from "next/server";

// Aplikacija menja kod iz Safarija za svoj kolačić sesije. Traži se JSON, jer
// ga tuđa strana ne može poslati bez dozvole (CORS) — inače bi mogla nekoga
// da prijavi na svoj nalog.
export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Neispravan zahtev." }, { status: 415 });
  }

  const body: unknown = await request.json().catch(() => null);
  const { code, verifier } = (body ?? {}) as Record<string, unknown>;
  if (typeof code !== "string" || typeof verifier !== "string") {
    return Response.json({ error: "Neispravan zahtev." }, { status: 400 });
  }

  try {
    await signIn(IOS_PROVIDER, { code, verifier, redirect: false });
  } catch (error) {
    console.error("[ios] Prijava nije uspela:", error);
    return Response.json(
      { error: "Prijava je istekla. Pokušaj ponovo." },
      { status: 401 },
    );
  }
  return Response.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
}
