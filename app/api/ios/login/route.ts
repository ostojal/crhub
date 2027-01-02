import { auth, signIn } from "@/auth";
import { createLoginCode, isChallenge } from "@/lib/ios/login-code";
import type { NextRequest } from "next/server";

// Prijava za aplikaciju na iPhone-u, u Safariju koji ona otvori. Ko tamo još
// nije prijavljen ide prvo na Google, pa se vraća na istu adresu.
export async function GET(request: NextRequest) {
  const challenge = request.nextUrl.searchParams.get("challenge");
  if (!isChallenge(challenge)) {
    return Response.json({ error: "Neispravan zahtev." }, { status: 400 });
  }

  const user = (await auth())?.user;
  if (!user?.email) {
    return signIn("google", {
      redirectTo: `/api/ios/login?challenge=${challenge}`,
    });
  }

  const code = await createLoginCode(
    {
      sub: user.id ?? "",
      email: user.email,
      name: user.name ?? null,
      picture: user.image ?? null,
    },
    challenge,
  );
  return new Response(null, {
    status: 302,
    headers: {
      Location: `crhub://prijava?code=${encodeURIComponent(code)}`,
      "Cache-Control": "no-store",
    },
  });
}
