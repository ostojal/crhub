import "server-only";

import sanitizeHtml from "sanitize-html";
import {
  ALLOWED_ATTRIBUTES,
  ALLOWED_TAGS,
  IMAGE_SCHEMES,
  LINK_SCHEMES,
} from "./html-policy";

// Sadržaj pišu prijavljeni članovi tima, ali stiže i iz tuđih mejlova, a vraća
// se u editor i prikazuje drugima. Zato se HTML parsira i propušta samo ono
// što je na spisku — uklanjanje opasnih delova regularnim izrazima se lako
// zaobiđe (`<img/onerror=…>`, `href="java&#115;cript:…"`).
export function sanitizeEmailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: { "*": ALLOWED_ATTRIBUTES },
    allowedSchemes: LINK_SCHEMES,
    allowedSchemesByTag: { img: IMAGE_SCHEMES },
    allowProtocolRelative: false,
    // Inline stil ostaje kakav jeste — na njemu počiva formatiranje mejla
    parseStyleAttributes: false,
  });
}
