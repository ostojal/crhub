import { processCampaigns } from "@/lib/campaigns/engine";
import { syncInboxes, syncPersonalReplies } from "@/lib/campaigns/inbox-sync";
import { isCronAuthorized } from "@/lib/cron-auth";
import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";

// SMTP/IMAP veze i Gmail API pozivi umeju da potraju; posao se sam deli tako
// da stane u ovaj okvir (vidi rokove ispod)
export const maxDuration = 60;

// Slanje dobija prvih ~30s, čitanje odgovora ostatak do ~48s; ostatak je
// rezerva da se odgovor vrati pre isteka funkcije
const SEND_BUDGET_MS = 30_000;
const TOTAL_BUDGET_MS = 48_000;

export async function POST(request: NextRequest) {
  if (!isCronAuthorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const started = Date.now();

  const sending = await processCampaigns(started + SEND_BUDGET_MS);
  const inbox = await syncInboxes(started + TOTAL_BUDGET_MS);
  const personal = await syncPersonalReplies(started + TOTAL_BUDGET_MS);

  if (
    sending.sent +
      sending.failed +
      inbox.replies +
      inbox.bounces +
      personal.replies >
    0
  ) {
    revalidatePath("/kampanje", "layout");
    revalidatePath("/inbox");
    revalidatePath("/mejlovi");
    revalidatePath("/contacts");
    revalidatePath("/moji-kontakti");
    revalidatePath("/analitika");
  }

  return Response.json({
    sending,
    inbox,
    personal,
    ms: Date.now() - started,
  });
}
