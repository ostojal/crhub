import { isTrackingToken, verifyClick } from "@/lib/campaigns/tracking";
import { createClient } from "@/lib/supabase/server";
import type { NextRequest } from "next/server";

// Klik na link iz mejla kampanje: beleži se i odmah preusmerava na pravu
// adresu. Adresa je potpisana, pa ruta ne može da posluži kao otvoreno
// preusmeravanje na proizvoljan sajt.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const url = request.nextUrl.searchParams.get("u") ?? "";
  const signature = request.nextUrl.searchParams.get("s") ?? "";

  if (
    !isTrackingToken(token) ||
    !/^https?:\/\//i.test(url) ||
    !verifyClick(token, url, signature)
  ) {
    return new Response("Neispravan link.", { status: 400 });
  }

  const supabase = createClient();
  const { data: email } = await supabase
    .from("emails")
    .select("id, clicked_at, click_count, opened_at, open_count")
    .eq("tracking_token", token)
    .maybeSingle();

  if (email) {
    const now = new Date().toISOString();
    await supabase
      .from("emails")
      .update({
        clicked_at: email.clicked_at ?? now,
        click_count: email.click_count + 1,
        // Klik znači i da je mejl otvoren (i kad su slike blokirane)
        opened_at: email.opened_at ?? now,
        open_count: Math.max(email.open_count, 1),
      })
      .eq("id", email.id);
  }

  return Response.redirect(url, 302);
}
