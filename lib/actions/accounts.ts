"use server";

import { testAccount } from "@/lib/campaigns/accounts";
import {
  MAX_ACCOUNT_DAILY_LIMIT,
  MAX_INTERVAL_MINUTES,
} from "@/lib/campaigns/constants";
import { MAX_SIGNATURE_CHARS } from "@/lib/constants";
import { checkRole } from "@/lib/dal";
import { decryptSecret, encryptSecret } from "@/lib/email/crypto";
import { revokeRefreshToken } from "@/lib/email/google";
import { verifyImap } from "@/lib/email/imap";
import { sanitizeEmailHtml } from "@/lib/email/sanitize";
import { verifySmtp } from "@/lib/email/smtp";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/lib/types";
import { cleanText, escapeLike, isId, normalizeEmail } from "@/lib/validate";
import { revalidatePath } from "next/cache";

const NO_PERMISSION = "Nemaš dozvolu za ovu akciju.";

function revalidateAccounts() {
  revalidatePath("/kampanje", "layout");
}

const HOST_PATTERN =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

function isPort(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value < 65536
  );
}

function isIntIn(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

export type SmtpAccountInput = {
  id?: number;
  email: string;
  fromName: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  // Prazno pri izmeni = lozinka ostaje ista
  smtpPassword: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  imapUser: string;
  imapPassword: string;
  // IMAP lozinka ista kao SMTP (najčešći slučaj)
  imapSameAsSmtp: boolean;
  dailyLimit: number;
  minIntervalMinutes: number;
  maxIntervalMinutes: number;
};

// Razmak "od–do" minuta; null = ispravno
function intervalError(min: number, max: number): string | null {
  if (
    !isIntIn(min, 1, MAX_INTERVAL_MINUTES) ||
    !isIntIn(max, 1, MAX_INTERVAL_MINUTES)
  ) {
    return `Razmak između mejlova mora biti između 1 i ${MAX_INTERVAL_MINUTES} minuta.`;
  }
  if (max < min) return 'Razmak "do" ne može biti manji od razmaka "od".';
  return null;
}

// Dodavanje ili izmena SMTP/IMAP naloga. Veza se proverava pre čuvanja, da
// se pogrešna lozinka otkrije odmah, a ne tek kad kampanja krene.
export async function saveSmtpAccount(
  input: SmtpAccountInput,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  const email = normalizeEmail(input.email ?? "");
  if (!email) return { ok: false, error: "Unesi ispravnu email adresu." };

  const smtpHost = input.smtpHost?.trim().toLowerCase() ?? "";
  if (!HOST_PATTERN.test(smtpHost) || !isPort(input.smtpPort)) {
    return { ok: false, error: "Proveri SMTP server i port." };
  }

  const imapHost = input.imapHost?.trim().toLowerCase() ?? "";
  if (imapHost && (!HOST_PATTERN.test(imapHost) || !isPort(input.imapPort))) {
    return { ok: false, error: "Proveri IMAP server i port." };
  }

  if (!isIntIn(input.dailyLimit, 1, MAX_ACCOUNT_DAILY_LIMIT)) {
    return {
      ok: false,
      error: `Dnevni limit mora biti između 1 i ${MAX_ACCOUNT_DAILY_LIMIT}.`,
    };
  }
  const smtpIntervalError = intervalError(
    input.minIntervalMinutes,
    input.maxIntervalMinutes,
  );
  if (smtpIntervalError) return { ok: false, error: smtpIntervalError };

  const supabase = createClient();

  let existing: {
    id: number;
    smtp_pass_enc: string | null;
    imap_pass_enc: string | null;
  } | null = null;

  if (input.id !== undefined) {
    if (!isId(input.id)) return { ok: false, error: "Nepoznat nalog." };
    const { data } = await supabase
      .from("email_accounts")
      .select("id, provider, smtp_pass_enc, imap_pass_enc")
      .eq("id", input.id)
      .maybeSingle();
    if (!data || data.provider !== "smtp") {
      return { ok: false, error: "Nalog više ne postoji." };
    }
    existing = data;
  } else {
    const { data: duplicate } = await supabase
      .from("email_accounts")
      .select("id")
      .ilike("email", escapeLike(email))
      .maybeSingle();
    if (duplicate) {
      return { ok: false, error: "Nalog sa ovom adresom je već povezan." };
    }
  }

  const smtpUser = input.smtpUser?.trim() || email;
  const smtpPassword =
    input.smtpPassword ||
    (existing?.smtp_pass_enc ? decryptSecret(existing.smtp_pass_enc) : "");
  if (!smtpPassword) return { ok: false, error: "Unesi SMTP lozinku." };

  const imapUser = input.imapUser?.trim() || smtpUser;
  const imapPassword = input.imapSameAsSmtp
    ? smtpPassword
    : input.imapPassword ||
      (existing?.imap_pass_enc ? decryptSecret(existing.imap_pass_enc) : "");

  const smtpSecure = !!input.smtpSecure;
  const imapSecure = !!input.imapSecure;

  const [smtpCheck, imapCheck] = await Promise.all([
    verifySmtp({
      host: smtpHost,
      port: input.smtpPort,
      secure: smtpSecure,
      user: smtpUser,
      pass: smtpPassword,
    }),
    imapHost && imapPassword
      ? verifyImap({
          host: imapHost,
          port: input.imapPort,
          secure: imapSecure,
          user: imapUser,
          pass: imapPassword,
        })
      : Promise.resolve({ ok: true as const }),
  ]);

  if (!smtpCheck.ok) {
    return { ok: false, error: `SMTP veza nije uspela: ${smtpCheck.error}` };
  }
  if (!imapCheck.ok) {
    return { ok: false, error: `IMAP veza nije uspela: ${imapCheck.error}` };
  }

  const fields = {
    email,
    from_name: cleanText(input.fromName, 100),
    provider: "smtp" as const,
    smtp_host: smtpHost,
    smtp_port: input.smtpPort,
    smtp_secure: smtpSecure,
    smtp_user: smtpUser,
    smtp_pass_enc: encryptSecret(smtpPassword),
    imap_host: imapHost || null,
    imap_port: imapHost ? input.imapPort : null,
    imap_secure: imapHost ? imapSecure : null,
    imap_user: imapHost ? imapUser : null,
    imap_pass_enc:
      imapHost && imapPassword ? encryptSecret(imapPassword) : null,
    daily_limit: input.dailyLimit,
    min_interval_minutes: input.minIntervalMinutes,
    max_interval_minutes: input.maxIntervalMinutes,
    status: "active" as const,
    last_error: null,
    updated_at: new Date().toISOString(),
  };

  const { error } = existing
    ? await supabase.from("email_accounts").update(fields).eq("id", existing.id)
    : await supabase
        .from("email_accounts")
        .insert({ ...fields, created_by: me.id });

  if (error) {
    return {
      ok: false,
      error:
        error.code === "23505"
          ? "Nalog sa ovom adresom je već povezan."
          : "Greška pri čuvanju naloga.",
    };
  }

  revalidateAccounts();
  return {
    ok: true,
    message: imapHost
      ? "Nalog je povezan — slanje i čitanje odgovora rade."
      : "Nalog je povezan. Bez IMAP-a aplikacija ne vidi odgovore.",
  };
}

export type AccountSettingsInput = {
  id: number;
  fromName: string;
  dailyLimit: number;
  minIntervalMinutes: number;
  maxIntervalMinutes: number;
  rampUp: boolean;
  rampStart: number;
  rampStep: number;
  signature: string;
  paused: boolean;
};

export async function updateAccountSettings(
  input: AccountSettingsInput,
): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };

  if (!isId(input.id)) return { ok: false, error: "Nepoznat nalog." };
  if (!isIntIn(input.dailyLimit, 1, MAX_ACCOUNT_DAILY_LIMIT)) {
    return {
      ok: false,
      error: `Dnevni limit mora biti između 1 i ${MAX_ACCOUNT_DAILY_LIMIT}.`,
    };
  }
  if (input.rampUp) {
    if (!isIntIn(input.rampStart, 1, MAX_ACCOUNT_DAILY_LIMIT)) {
      return {
        ok: false,
        error: `Početni broj mejlova mora biti između 1 i ${MAX_ACCOUNT_DAILY_LIMIT}.`,
      };
    }
    if (!isIntIn(input.rampStep, 1, MAX_ACCOUNT_DAILY_LIMIT)) {
      return {
        ok: false,
        error: `Dnevno povećanje mora biti između 1 i ${MAX_ACCOUNT_DAILY_LIMIT}.`,
      };
    }
  }
  const settingsIntervalError = intervalError(
    input.minIntervalMinutes,
    input.maxIntervalMinutes,
  );
  if (settingsIntervalError) return { ok: false, error: settingsIntervalError };

  const signature = input.signature?.trim() ?? "";
  if (signature.length > MAX_SIGNATURE_CHARS) {
    return { ok: false, error: "Potpis je prevelik (smanji slike)." };
  }

  const supabase = createClient();
  const { data: account } = await supabase
    .from("email_accounts")
    .select("status, ramp_up")
    .eq("id", input.id)
    .maybeSingle();
  if (!account) return { ok: false, error: "Nalog više ne postoji." };

  // Pokvaren nalog se ne "odpauzira" ovde — popravlja se ponovnim povezivanjem
  const status =
    account.status === "broken" ? "broken" : input.paused ? "paused" : "active";

  const { error } = await supabase
    .from("email_accounts")
    .update({
      from_name: cleanText(input.fromName, 100),
      daily_limit: input.dailyLimit,
      min_interval_minutes: input.minIntervalMinutes,
      max_interval_minutes: input.maxIntervalMinutes,
      ramp_up: !!input.rampUp,
      ...(input.rampUp
        ? { ramp_start: input.rampStart, ramp_step: input.rampStep }
        : {}),
      // Zagrevanje kreće od dana kad je uključeno; ponovno uključivanje ga
      // vraća na početak
      ...(input.rampUp && !account.ramp_up
        ? { ramp_started_at: new Date().toISOString() }
        : {}),
      signature: signature ? sanitizeEmailHtml(signature) : null,
      status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.id);

  if (error) return { ok: false, error: "Greška pri čuvanju podešavanja." };

  revalidateAccounts();
  return { ok: true, message: "Podešavanja naloga su sačuvana." };
}

export async function testEmailAccount(id: number): Promise<ActionResult> {
  const me = await checkRole("admin", "editor");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (!isId(id)) return { ok: false, error: "Nepoznat nalog." };

  const supabase = createClient();
  const { data: account } = await supabase
    .from("email_accounts")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (!account) return { ok: false, error: "Nalog više ne postoji." };

  const result = await testAccount(account);

  if (!result.sending.ok) {
    await supabase
      .from("email_accounts")
      .update({
        status: "broken",
        last_error: result.sending.error?.slice(0, 500) ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    revalidateAccounts();
    return { ok: false, error: `Slanje ne radi: ${result.sending.error}` };
  }

  // Ispravna veza vraća pokvaren nalog u rad
  if (account.status === "broken") {
    await supabase
      .from("email_accounts")
      .update({
        status: "active",
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
  }
  revalidateAccounts();

  if (result.reading && !result.reading.ok) {
    return {
      ok: false,
      error: `Slanje radi, ali čitanje odgovora ne: ${result.reading.error}`,
    };
  }

  return {
    ok: true,
    message: result.reading
      ? "Veza radi — slanje i čitanje odgovora su u redu."
      : "Slanje radi. IMAP nije podešen, pa aplikacija ne vidi odgovore.",
  };
}

export async function deleteEmailAccount(id: number): Promise<ActionResult> {
  const me = await checkRole("admin");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (!isId(id)) return { ok: false, error: "Nepoznat nalog." };

  const supabase = createClient();
  const { data: account } = await supabase
    .from("email_accounts")
    .select("provider, refresh_token_enc")
    .eq("id", id)
    .maybeSingle();
  if (!account) return { ok: false, error: "Nalog više ne postoji." };

  const { error } = await supabase.from("email_accounts").delete().eq("id", id);
  if (error) return { ok: false, error: "Greška pri brisanju naloga." };

  if (account.provider === "gmail" && account.refresh_token_enc) {
    try {
      await revokeRefreshToken(decryptSecret(account.refresh_token_enc));
    } catch {
      // Token je možda već nevažeći — nalog je svakako uklonjen
    }
  }

  revalidateAccounts();
  return { ok: true, message: "Nalog je uklonjen." };
}

// --- Lista blokiranih ---

const DOMAIN_PATTERN =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

// Više adresa ili domena odjednom, odvojenih zarezom ili novim redom
export async function addBlocklistEntries(text: string): Promise<ActionResult> {
  const me = await checkRole("admin", "editor");
  if (!me) return { ok: false, error: NO_PERMISSION };

  const values = [
    ...new Set(
      (text ?? "")
        .split(/[\s,;]+/)
        .map((v) => v.trim().toLowerCase().replace(/^@/, ""))
        .filter(Boolean),
    ),
  ];

  const valid = values.filter(
    (v) => normalizeEmail(v) !== null || DOMAIN_PATTERN.test(v),
  );
  if (valid.length === 0) {
    return { ok: false, error: "Unesi bar jednu ispravnu adresu ili domen." };
  }
  if (valid.length > 1000) {
    return { ok: false, error: "Najviše 1000 unosa odjednom." };
  }

  const supabase = createClient();
  const { data: existing } = await supabase
    .from("email_blocklist")
    .select("value")
    .in("value", valid);
  const known = new Set((existing ?? []).map((r) => r.value.toLowerCase()));
  const fresh = valid.filter((v) => !known.has(v));

  if (fresh.length > 0) {
    const { error } = await supabase.from("email_blocklist").insert(
      fresh.map((value) => ({
        value,
        reason: "manual" as const,
        created_by: me.email,
      })),
    );
    if (error) return { ok: false, error: "Greška pri upisu." };
  }

  revalidateAccounts();
  const skipped = values.length - valid.length;
  return {
    ok: true,
    message: `Dodato: ${fresh.length}.${skipped ? ` Neispravnih preskočeno: ${skipped}.` : ""}`,
  };
}

export async function removeBlocklistEntry(id: number): Promise<ActionResult> {
  const me = await checkRole("admin", "editor");
  if (!me) return { ok: false, error: NO_PERMISSION };
  if (!isId(id)) return { ok: false, error: "Nepoznat unos." };

  const supabase = createClient();
  const { error } = await supabase
    .from("email_blocklist")
    .delete()
    .eq("id", id);
  if (error) return { ok: false, error: "Greška pri brisanju." };

  revalidateAccounts();
  return { ok: true, message: "Uklonjeno sa liste." };
}
