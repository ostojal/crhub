import { isTrackingToken } from "@/lib/campaigns/tracking";
import { createClient } from "@/lib/supabase/server";
import type { NextRequest } from "next/server";

// Providan GIF 1×1
const PIXEL = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64",
);

function pixel() {
  return new Response(PIXEL, {
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
    },
  });
}

// Otvaranje mejla: klijent primaoca je učitao nevidljivu sliku. Neki klijenti
// (Apple Mail, Gmail proxy) učitavaju slike sami, pa je broj otvaranja
// približan.
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!isTrackingToken(token)) return pixel();

  const supabase = createClient();
  const { data: email } = await supabase
    .from("emails")
    .select("id, opened_at, open_count")
    .eq("tracking_token", token)
    .maybeSingle();

  if (email) {
    await supabase
      .from("emails")
      .update({
        opened_at: email.opened_at ?? new Date().toISOString(),
        open_count: email.open_count + 1,
      })
      .eq("id", email.id);
  }

  return pixel();
}
