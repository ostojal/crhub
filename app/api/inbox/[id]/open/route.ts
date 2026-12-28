import { getCurrentUser } from "@/lib/dal";
import {
  getProjects,
  PROJECT_COOKIE,
  PROJECT_COOKIE_MAX_AGE,
} from "@/lib/projects";
import { createClient } from "@/lib/supabase/server";
import { isId } from "@/lib/validate";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Otvaranje poruke iz push obaveštenja. Inbox prikazuje samo aktivan projekat,
// a obaveštenje može da stigne sa bilo kog, pa se prvo prelazi na njegov.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.redirect(new URL("/login", request.nextUrl));

  const inbox = new URL("/inbox", request.nextUrl);
  const id = Number((await params).id);
  if (!isId(id)) return NextResponse.redirect(inbox);

  const { data: message } = await createClient()
    .from("inbox_messages")
    .select("project_id")
    .eq("id", id)
    .maybeSingle();
  const project = (await getProjects()).find(
    (row) => row.id === message?.project_id,
  );
  if (!project) return NextResponse.redirect(inbox);

  (await cookies()).set(PROJECT_COOKIE, project.slug, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: PROJECT_COOKIE_MAX_AGE,
    secure: process.env.NODE_ENV === "production",
  });

  // Da li sme da vidi poruku proverava sama stranica
  inbox.searchParams.set("m", String(id));
  return NextResponse.redirect(inbox);
}
