import { getCurrentUser, getSession } from "@/lib/dal";
import {
  loadProjectsScreen,
  loadSession,
  NotFoundError,
  SCREENS,
} from "@/lib/ios/screens";
import { getActiveProject, NO_PROJECT_ERROR } from "@/lib/projects";
import type { NextRequest } from "next/server";

export const maxDuration = 60;

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

// Podaci za jedan ekran aplikacije, u istom obimu kao strana na sajtu
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  // Projekat ne zavisi od korisnika, pa njegov upit kreće istovremeno
  void getActiveProject();
  const me = await getCurrentUser();
  if (!me) {
    // Prijavljen, ali mu administrator još nije dao ulogu
    const email = (await getSession())?.user?.email;
    return email
      ? json({ error: "Nalog čeka odobrenje.", pending: email }, 403)
      : json({ error: "Prijava je istekla." }, 401);
  }

  try {
    if (name === "sesija") return json(await loadSession(me));
    if (name === "projekti" && me.role === "admin") {
      return json(await loadProjectsScreen());
    }

    const screen = Object.hasOwn(SCREENS, name) ? SCREENS[name] : null;
    if (!screen || !screen.roles.includes(me.role)) {
      return json({ error: "Nemaš pristup ovoj strani." }, 403);
    }
    const project = await getActiveProject();
    if (!project) return json({ error: NO_PROJECT_ERROR }, 409);

    return json(
      await screen.load({
        me,
        project,
        params: Object.fromEntries(request.nextUrl.searchParams),
      }),
    );
  } catch (error) {
    if (error instanceof NotFoundError)
      return json({ error: error.message }, 404);
    console.error(`[ios] Ekran ${name}:`, error);
    return json({ error: "Podaci nisu učitani. Pokušaj ponovo." }, 500);
  }
}
