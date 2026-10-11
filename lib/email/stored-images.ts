import "server-only";

import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

type Client = SupabaseClient<Database>;

// Slike nalepljene u mejl (najčešće logo iz potpisa) su base64 data: URL-ovi.
// Da ista slika ne bi bila snimljena uz svaki mejl, u bazu ide jednom (tabela
// email_images, vidi db/email-images.sql), a telo mejla nosi samo referencu
// `crhub-img:<hash>`. Pri slanju i prikazu referenca se vraća u data: URL.

const REF_PREFIX = "crhub-img:";

const DATA_IMAGE_SRC =
  /src\s*=\s*"data:(image\/[a-z0-9.+-]+);base64,([^"]+)"/gi;
const IMAGE_REF_SRC = /src\s*=\s*"crhub-img:([0-9a-f]{64})"/gi;

// Isto računa i migracija u db/email-images.sql
function imageHash(mimeType: string, data: string): string {
  return createHash("sha256").update(`${mimeType};${data}`).digest("hex");
}

export async function storeInlineImages(
  supabase: Client,
  html: string,
): Promise<{ ok: true; html: string } | { ok: false }> {
  const images = new Map<
    string,
    { hash: string; mime_type: string; data: string }
  >();

  const result = html.replace(
    DATA_IMAGE_SRC,
    (_match, mimeType: string, data: string) => {
      const hash = imageHash(mimeType, data);
      images.set(hash, { hash, mime_type: mimeType, data });
      return `src="${REF_PREFIX}${hash}"`;
    },
  );

  if (images.size === 0) return { ok: true, html };

  const { error } = await supabase
    .from("email_images")
    .upsert([...images.values()], {
      onConflict: "hash",
      ignoreDuplicates: true,
    });

  // Bez snimljene slike referenca bi ostala prazna, pa se mejl ne snima
  if (error) return { ok: false };

  for (const image of images.values()) rememberImage(image);

  return { ok: true, html: result };
}

// Hash određuje sadržaj, pa se slika nikad ne menja — bezbedno je pamtiti
// je dok instanca živi (cron šalje isti potpis uz svaki mejl)
const IMAGE_CACHE_MAX_ENTRIES = 200;
const imageCache = new Map<string, { mime_type: string; data: string }>();

function rememberImage(image: {
  hash: string;
  mime_type: string;
  data: string;
}) {
  if (imageCache.size >= IMAGE_CACHE_MAX_ENTRIES) {
    imageCache.delete(imageCache.keys().next().value!);
  }
  imageCache.set(image.hash, { mime_type: image.mime_type, data: image.data });
}

export async function restoreInlineImages(
  supabase: Client,
  html: string,
): Promise<string> {
  const hashes = new Set(
    [...html.matchAll(IMAGE_REF_SRC)].map((match) => match[1]),
  );
  if (hashes.size === 0) return html;

  const missing = [...hashes].filter((hash) => !imageCache.has(hash));
  if (missing.length > 0) {
    const { data } = await supabase
      .from("email_images")
      .select("hash, mime_type, data")
      .in("hash", missing);

    for (const image of data ?? []) rememberImage(image);
  }

  return html.replace(IMAGE_REF_SRC, (_match, hash: string) => {
    const image = imageCache.get(hash);
    // Nestala slika se izbacuje (isto kao neispravna u extractInlineImages)
    return image
      ? `src="data:${image.mime_type};base64,${image.data}"`
      : 'src=""';
  });
}
