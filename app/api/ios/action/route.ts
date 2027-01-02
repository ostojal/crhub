import { getCurrentUser } from "@/lib/dal";
import { findAction } from "@/lib/ios/actions";
import type { NextRequest } from "next/server";

// Slanje mejla i uvoz umeju da potraju
export const maxDuration = 60;

// Dugmad u aplikaciji pozivaju iste server akcije kao sajt. Traži se JSON, jer
// ga tuđa strana ne može poslati bez dozvole (CORS).
export async function POST(request: NextRequest) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Neispravan zahtev." }, { status: 415 });
  }
  if (!(await getCurrentUser())) {
    return Response.json({ error: "Prijava je istekla." }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  const { name, args } = (body ?? {}) as Record<string, unknown>;
  const action = findAction(name);
  if (!action || !Array.isArray(args)) {
    return Response.json({ error: "Nepoznata radnja." }, { status: 400 });
  }

  try {
    return Response.json((await action(...args)) ?? { ok: true }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error(`[ios] Akcija ${String(name)}:`, error);
    return Response.json(
      { error: "Nešto nije u redu na serveru. Pokušaj ponovo." },
      { status: 500 },
    );
  }
}
