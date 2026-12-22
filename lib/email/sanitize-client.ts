import DOMPurify from "dompurify";
import {
  ALLOWED_ATTRIBUTES,
  ALLOWED_TAGS,
  IMAGE_SCHEMES,
  LINK_SCHEMES,
} from "./html-policy";

const SCHEMES = [...new Set([...LINK_SCHEMES, ...IMAGE_SCHEMES])]
  .filter((scheme) => scheme !== "data")
  .join("|");

// Dozvoljene šeme, ili adresa bez šeme (npr. {{link}} u šablonu)
const ALLOWED_URI = new RegExp(
  `^(?:(?:${SCHEMES}):|[^a-z]|[a-z+.-]+(?:[^a-z+.\\-:]|$))`,
  "i",
);

// Ista pravila kao na serveru (lib/email/sanitize.ts), ali preko parsera samog
// pretraživača. DOMPurify bez DOM-a vraća ulaz netaknut, pa se na serveru
// (SSR) ne vraća ništa umesto neproverenog HTML-a.
export function sanitizeInBrowser(html: string): string {
  if (typeof window === "undefined") return "";

  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: ALLOWED_URI,
  });
}
