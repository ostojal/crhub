import { isCronAuthorized } from "@/lib/cron-auth";
import { recordHeartbeat } from "@/lib/cron-heartbeat";
import { sendDueDigests } from "@/lib/digest";
import { processDueEmails, type ProcessResult } from "@/lib/email/send";
import { pruneNotifications } from "@/lib/notifications";
import { promoteDueFollowUps } from "@/lib/follow-up";
import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";

// Slanje jedne serije mejlova sa prilozima ume da potraje
export const maxDuration = 60;

// Cron radi svakog minuta zbog zakazanih mejlova, ali rok za follow up se meri
// u danima — dovoljno je jednom na sat. Prozor od 5 minuta znači da propao
// poziv ne preskače ceo sat.
function isFollowUpTurn(now = new Date()): boolean {
  return now.getMinutes() < 5;
}

export async function POST(request: NextRequest) {
  if (!isCronAuthorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const started = Date.now();
  let result: ProcessResult;
  try {
    result = await processDueEmails();
  } catch (error) {
    const message = error instanceof Error ? error.message : "greška";
    console.error("[cron] Zakazani mejlovi:", error);
    await recordHeartbeat("emails", message);
    return Response.json({ error: message }, { status: 500 });
  }

  // Isti poziv nosi i podsetnike za follow up — nema potrebe za drugim cron
  // poslom. Sekcija na /mejlovi se ionako računa uživo, pa ovaj upis samo
  // upisuje status koji vide tabela kontakata i analitika.
  if (isFollowUpTurn()) await pruneNotifications();
  const { promoted } = isFollowUpTurn()
    ? await promoteDueFollowUps()
    : { promoted: 0 };

  // Dnevni pregled zadataka (jednom dnevno po korisniku koji ga je uključio)
  const digests = await sendDueDigests(started + 48_000).catch((error) => {
    console.error("[cron] Dnevni pregled:", error);
    return 0;
  });
  await recordHeartbeat("emails", result.error ?? null);

  if (result.sent + result.failed + result.cancelled + promoted > 0) {
    revalidatePath("/mejlovi");
    revalidatePath("/moji-kontakti");
    revalidatePath("/contacts");
    revalidatePath("/analitika");
  }

  return Response.json({ ...result, promoted, digests });
}
