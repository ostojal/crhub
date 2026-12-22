import { processCampaigns } from "@/lib/campaigns/engine";
import { syncInboxes, syncPersonalReplies } from "@/lib/campaigns/inbox-sync";
import { isCronAuthorized } from "@/lib/cron-auth";
import { recordHeartbeat } from "@/lib/cron-heartbeat";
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

  // Greška u jednom delu ne sme da zaustavi ostale
  const errors: string[] = [];
  const run = async <T>(name: string, job: Promise<T>, empty: T) => {
    try {
      return await job;
    } catch (error) {
      console.error(`[cron] ${name}:`, error);
      errors.push(
        `${name}: ${error instanceof Error ? error.message : "greška"}`,
      );
      return empty;
    }
  };

  const sending = await run(
    "slanje",
    processCampaigns(started + SEND_BUDGET_MS),
    { campaigns: 0, sent: 0, failed: 0, completed: 0 },
  );
  const inbox = await run("inbox", syncInboxes(started + TOTAL_BUDGET_MS), {
    accounts: 0,
    replies: 0,
    bounces: 0,
    errors: 0,
  });
  const personal = await run(
    "lični odgovori",
    syncPersonalReplies(started + TOTAL_BUDGET_MS),
    { checked: 0, replies: 0 },
  );
  if ("error" in sending && sending.error) errors.push(sending.error);
  await recordHeartbeat("campaigns", errors.join("; ") || null);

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
