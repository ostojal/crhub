import { auth, signIn } from "@/auth";
import { markIosConnect } from "@/lib/ios/google";
import { NextResponse, type NextRequest } from "next/server";

// Početak povezivanja Gmail-a iz aplikacije: lični nalog ili nalog za kampanje
// (?za=kampanje). U Safariju je prijava obično ostala od prijave u aplikaciju;
// ako nije, prvo ide ona.
export async function GET(request: NextRequest) {
  const forCampaigns = request.nextUrl.searchParams.get("za") === "kampanje";
  if (!(await auth())?.user) {
    return signIn("google", {
      redirectTo: `/api/ios/google${forCampaigns ? "?za=kampanje" : ""}`,
    });
  }
  await markIosConnect();
  return NextResponse.redirect(
    new URL(
      forCampaigns ? "/api/accounts/google/connect" : "/api/google/connect",
      request.nextUrl,
    ),
  );
}
