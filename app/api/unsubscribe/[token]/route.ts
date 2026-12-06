import { APP_NAME } from "@/lib/constants";
import { isTrackingToken } from "@/lib/campaigns/tracking";
import { unsubscribeByToken } from "@/lib/campaigns/unsubscribe";
import { escapeHtml } from "@/lib/email/html";
import type { NextRequest } from "next/server";

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html>
<html lang="sr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
  body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f6f7;color:#1f2937;margin:0;display:grid;place-items:center;min-height:100vh}
  main{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:32px;max-width:420px;margin:16px;text-align:center}
  h1{font-size:20px;margin:0 0 12px}
  p{color:#4b5563;line-height:1.5}
  button{background:#111827;color:#fff;border:0;border-radius:999px;padding:10px 20px;font-size:15px;cursor:pointer}
</style></head>
<body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`;

  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

// GET samo prikazuje potvrdu — skeneri linkova u mejl serverima otvaraju
// svaki link, pa bi odjava na GET odjavljivala ljude koji to nisu tražili
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!isTrackingToken(token)) {
    return page(
      "Link nije ispravan",
      "<p>Link za odjavu nije ispravan.</p>",
      404,
    );
  }

  return page(
    "Odjava sa mejlova",
    `<p>Da li želiš da više ne primaš ovakve poruke?</p>
     <form method="post"><button type="submit">Odjavi me</button></form>`,
  );
}

// POST: dugme sa stranice ili "One-Click" odjava iz mejl klijenta (RFC 8058)
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!isTrackingToken(token)) {
    return page(
      "Link nije ispravan",
      "<p>Link za odjavu nije ispravan.</p>",
      404,
    );
  }

  const result = await unsubscribeByToken(token);
  if (!result.ok) {
    return page(
      "Link nije ispravan",
      "<p>Link za odjavu nije ispravan.</p>",
      404,
    );
  }

  return page(
    "Odjavljen si",
    `<p>Adresa ${escapeHtml(result.email ?? "")} više neće primati ove poruke.</p><p style="font-size:12px;color:#9ca3af">${escapeHtml(APP_NAME)}</p>`,
  );
}
