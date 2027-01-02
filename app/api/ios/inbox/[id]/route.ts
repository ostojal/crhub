import { markInboxRead, replyToInboxMessage } from "@/lib/actions/inbox";
import { getCurrentUser } from "@/lib/dal";
import { textToHtml } from "@/lib/email/html";
import { unreadEverywhere } from "@/lib/inbox-unread";
import { createClient } from "@/lib/supabase/server";
import { isId } from "@/lib/validate";
import type { NextRequest } from "next/server";

// Slanje odgovora ide preko Gmail-a ili SMTP-a i ume da potraje
export const maxDuration = 60;

const MAX_REPLY_CHARS = 10_000;

// Dugmad na samom obaveštenju: „Odgovori” i „Pročitano”. Aplikacija tada radi
// u pozadini, bez otvorene strane, pa ne može da pozove server akciju. Pristup
// poruci proveravaju akcije.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Neispravan zahtev." }, { status: 415 });
  }
  const me = await getCurrentUser();
  if (!me) {
    return Response.json(
      { error: "Prijava je istekla. Otvori aplikaciju i prijavi se." },
      { status: 401 },
    );
  }

  const id = Number((await params).id);
  const body: unknown = await request.json().catch(() => null);
  const { action, text } = (body ?? {}) as Record<string, unknown>;
  if (!isId(id)) {
    return Response.json({ error: "Nepoznata poruka." }, { status: 400 });
  }

  let result;
  if (action === "read") {
    result = await markInboxRead([id], true);
  } else if (action === "reply" && typeof text === "string") {
    if (text.length > MAX_REPLY_CHARS) {
      return Response.json({ error: "Poruka je prevelika." }, { status: 400 });
    }
    result = await replyToInboxMessage(id, textToHtml(text.trim()));
  } else {
    return Response.json({ error: "Nepoznata radnja." }, { status: 400 });
  }

  if (!result.ok)
    return Response.json({ error: result.error }, { status: 422 });
  return Response.json({
    message: result.message ?? null,
    badge: await unreadEverywhere(createClient(), me),
  });
}
