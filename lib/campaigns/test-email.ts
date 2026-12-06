// Sastavljanje probnog mejla kampanje. Koristi tekst koji je TRENUTNO u
// editoru (i nesačuvane izmene), sa podacima prvog leada — proba mora da
// pokaže ono što korisnik vidi, a ne staru sačuvanu verziju.

import {
  extractInlineImages,
  htmlToText,
  isEmptyHtml,
  sanitizeEmailHtml,
  type InlineImage,
} from "@/lib/email/html";
import type {
  PlaceholderContact,
  PlaceholderSender,
} from "@/lib/email/placeholders";
import {
  renderCampaignText,
  spintaxSeed,
  unresolvedPlaceholders,
} from "./render";

export type TestEmailInput = {
  subject: string;
  body: string;
  position: number;
  contact: PlaceholderContact;
  custom: Record<string, string>;
  seedId: number;
  sender: PlaceholderSender;
  signature: string | null;
  textOnly: boolean;
};

export type ComposedTestEmail =
  | {
      ok: true;
      subject: string;
      bodyHtml: string | null;
      bodyText: string;
      inlineImages: InlineImage[];
      // Polja koja ni prvi lead nema (prikazuju se u mejlu kao {{...}})
      unresolved: string[];
    }
  | { ok: false; error: string };

export function composeTestEmail(input: TestEmailInput): ComposedTestEmail {
  const body = sanitizeEmailHtml(input.body ?? "");
  if (isEmptyHtml(body)) {
    return { ok: false, error: "Korak nema tekst — napiši tekst mejla." };
  }
  if (!input.subject?.trim() || /^re:\s*$/i.test(input.subject.trim())) {
    return {
      ok: false,
      error:
        input.position > 1
          ? "Prvi korak nema naslov — follow up u istoj niti ga preuzima."
          : "Unesi naslov mejla.",
    };
  }

  const render = (text: string, html: boolean) =>
    renderCampaignText(text, {
      contact: input.contact,
      sender: input.sender,
      custom: input.custom,
      seed: spintaxSeed(input.seedId, input.position),
      html,
    });

  const subject = render(input.subject, false);
  let html = render(body, true).replace(
    /\{\{\s*odjava\s*\}\}/gi,
    '<a href="#">odjavite se</a>',
  );
  if (input.signature?.trim()) html = `${html}<br><br>${input.signature}`;

  const { html: mimeHtml, images } = extractInlineImages(html);

  return {
    ok: true,
    subject: `[PROBA] ${subject}`,
    bodyHtml: input.textOnly ? null : mimeHtml,
    bodyText: htmlToText(mimeHtml),
    inlineImages: input.textOnly ? [] : images,
    unresolved: [
      ...new Set([
        ...unresolvedPlaceholders(subject),
        ...unresolvedPlaceholders(html),
      ]),
    ],
  };
}
