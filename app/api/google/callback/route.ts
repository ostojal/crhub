import { getCurrentUser } from "@/lib/dal";
import { encryptSecret } from "@/lib/email/crypto";
import {
  exchangeCode,
  GMAIL_READONLY_SCOPE,
  OAUTH_ACCOUNT_STATE_COOKIE,
  OAUTH_STATE_COOKIE,
} from "@/lib/email/google";
import { takeIosConnect } from "@/lib/ios/google";
import { createClient } from "@/lib/supabase/server";
import { escapeLike } from "@/lib/validate";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Razlog neuspeha se prenosi kroz ?gmail=..., a pun tekst greške ide u log
// servera — inače svaki neuspeh izgleda isto i ne zna se šta da se popravi
type Outcome = "connected" | "denied" | "state" | "google" | "mismatch" | "db";

// Ako je povezivanje krenulo iz aplikacije za iPhone, vraća se u nju
async function finish(request: NextRequest, path: string, outcome: string) {
  if (await takeIosConnect()) {
    return new NextResponse(null, {
      status: 302,
      headers: { Location: `crhub://gmail?gmail=${outcome}` },
    });
  }
  return NextResponse.redirect(
    new URL(`${path}?gmail=${outcome}`, request.nextUrl),
  );
}

function back(request: NextRequest, outcome: Outcome) {
  return finish(request, "/mejlovi", outcome);
}

// Ishod povezivanja naloga za kampanje ide na /kampanje/nalozi?gmail=...
type AccountOutcome =
  "connected" | "denied" | "state" | "google" | "db" | "scope";

function backToAccounts(request: NextRequest, outcome: AccountOutcome) {
  return finish(request, "/kampanje/nalozi", outcome);
}

// Gmail nalog za kampanje: bilo koji Google nalog, sa dozvolom za čitanje
// (bez nje aplikacija ne bi videla odgovore)
async function connectCampaignAccount(
  request: NextRequest,
  userId: number,
  expectedState: string,
) {
  const params = request.nextUrl.searchParams;
  const state = params.get("state");
  const code = params.get("code");

  if (params.get("error")) return backToAccounts(request, "denied");
  if (!code || !state || state !== expectedState) {
    return backToAccounts(request, "state");
  }

  const exchange = await exchangeCode(code);
  if (!exchange.ok) {
    console.error(`[accounts] Razmena koda nije uspela: ${exchange.error}`);
    return backToAccounts(request, "google");
  }

  const supabase = createClient();
  const now = new Date().toISOString();
  const fields = {
    provider: "gmail" as const,
    refresh_token_enc: encryptSecret(exchange.refreshToken),
    google_scopes: exchange.scope,
    status: "active" as const,
    last_error: null,
    updated_at: now,
  };

  const { data: existing } = await supabase
    .from("email_accounts")
    .select("id")
    .ilike("email", escapeLike(exchange.googleEmail))
    .maybeSingle();

  const { error } = existing
    ? await supabase.from("email_accounts").update(fields).eq("id", existing.id)
    : await supabase.from("email_accounts").insert({
        ...fields,
        email: exchange.googleEmail,
        from_name: exchange.googleName,
        created_by: userId,
      });

  if (error) {
    console.error(`[accounts] Upis naloga nije uspeo: ${error.message}`);
    return backToAccounts(request, "db");
  }

  return backToAccounts(
    request,
    exchange.scope.includes(GMAIL_READONLY_SCOPE) ? "connected" : "scope",
  );
}

export async function GET(request: NextRequest) {
  const me = await getCurrentUser();
  if (
    !me ||
    (me.role !== "admin" && me.role !== "editor" && me.role !== "user")
  ) {
    return NextResponse.redirect(new URL("/login", request.nextUrl));
  }

  const cookieStore = await cookies();

  const accountState = cookieStore.get(OAUTH_ACCOUNT_STATE_COOKIE)?.value;
  if (accountState) {
    cookieStore.delete(OAUTH_ACCOUNT_STATE_COOKIE);
    if (me.role !== "admin") {
      return NextResponse.redirect(new URL("/", request.nextUrl));
    }
    return connectCampaignAccount(request, me.id, accountState);
  }

  const expectedState = cookieStore.get(OAUTH_STATE_COOKIE)?.value;
  cookieStore.delete(OAUTH_STATE_COOKIE);

  const params = request.nextUrl.searchParams;
  const state = params.get("state");
  const code = params.get("code");

  const googleError = params.get("error");
  if (googleError) {
    console.error(`[gmail] Google je odbio zahtev: ${googleError}`);
    return back(request, "denied");
  }

  // CSRF zaštita: state iz cookie-ja mora da odgovara onom koji vraća Google
  if (!code || !state || state !== expectedState) {
    console.error("[gmail] Neispravan ili istekao state parametar.");
    return back(request, "state");
  }

  const exchange = await exchangeCode(code);
  if (!exchange.ok) {
    console.error(`[gmail] Razmena koda nije uspela: ${exchange.error}`);
    return back(request, "google");
  }

  // Povezivanje tuđeg sandučeta bi značilo slanje u tuđe ime — odbija se
  // pre nego što se ijedan token upiše
  if (exchange.googleEmail !== me.email.toLowerCase()) {
    return back(request, "mismatch");
  }

  const supabase = createClient();
  const { error } = await supabase.from("google_tokens").upsert(
    {
      user_id: me.id,
      google_email: exchange.googleEmail,
      refresh_token_enc: encryptSecret(exchange.refreshToken),
      status: "active",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );

  if (error) {
    console.error(`[gmail] Upis tokena nije uspeo: ${error.message}`);
    return back(request, "db");
  }

  return back(request, "connected");
}
