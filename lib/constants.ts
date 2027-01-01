// Ime aplikacije mora da se poklapa sa OAuth consent screen-om u Google
// Cloud-u, inače Google odbija verifikaciju
export const APP_NAME = "CR HUB";

// Kontakt na javnoj stranici i u politici privatnosti
export const SUPPORT_EMAIL = "info@fondigital.org";

export const ROLES = ["admin", "editor", "user"] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrator",
  editor: "Urednik",
  user: "Korisnik",
};

export const PENDING_ROLE_LABEL = "Na čekanju";

// Mejlovi se ne šalju petkom, subotom ni nedeljom — radni dani za slanje su
// ponedeljak–četvrtak (1–4 po ISO danima)
export const SEND_WEEKDAYS: ReadonlySet<number> = new Set([1, 2, 3, 4]);

// Kategorije partnera (db/contacts-categories.sql); NULL = bez kategorije
// Kategorije kontakata se čuvaju u tabeli contact_categories i dodaju iz
// aplikacije (lib/categories.ts). Ove tri su početne — koriste se i dok
// db/contacts-categories.sql još nije pokrenut.
export type LabelOption = {
  value: string;
  label: string;
  color: CategoryColor;
};

export type ContactCategory = LabelOption;

// Oznaka interesovanja na projektu (tabela interest_tags)
export type InterestTag = LabelOption;

export const CATEGORY_COLORS = [
  "violet",
  "teal",
  "orange",
  "pink",
  "indigo",
  "lime",
  "cyan",
  "rose",
  "yellow",
  "slate",
] as const;

export type CategoryColor = (typeof CATEGORY_COLORS)[number];

export const CATEGORY_COLOR_LABELS: Record<CategoryColor, string> = {
  violet: "Ljubičasta",
  teal: "Tirkizna",
  orange: "Narandžasta",
  pink: "Roze",
  indigo: "Indigo",
  lime: "Limeta",
  cyan: "Svetloplava",
  rose: "Crvenkasta",
  yellow: "Žuta",
  slate: "Siva",
};

export const DEFAULT_CONTACT_CATEGORIES: ContactCategory[] = [
  { value: "finansijski", label: "Finansijski", color: "violet" },
  { value: "naturalni", label: "Naturalni", color: "teal" },
  { value: "nagradni", label: "Nagradni", color: "orange" },
];

export const MAX_CATEGORY_LABEL_CHARS = 40;

export const NO_CATEGORY_LABEL = "Bez kategorije";

export const INTERACTION_TYPES = [
  "email",
  "poziv",
  "linkedin",
  "beleska",
] as const;

export type InteractionType = (typeof INTERACTION_TYPES)[number];

export const INTERACTION_TYPE_LABELS: Record<InteractionType, string> = {
  email: "Email",
  poziv: "Poziv",
  linkedin: "LinkedIn",
  beleska: "Beleška",
};

// Beleška stoji u istoriji kontakta, ali nije kontaktiranje: ne ulazi ni u
// jednu brojku u analitici, ne pomera status i ne pokreće follow up.
// Kolona `interactions.type` je običan tekst (bez check ograničenja), pa novi
// tip ne traži izmenu baze.
export const NOTE_TYPE = "beleska";

export const CONTACT_TYPES = INTERACTION_TYPES.filter(
  (type) => type !== NOTE_TYPE,
);

// PostgREST filter za "sve osim beleške"; redovi bez tipa se zadržavaju, jer
// bi ih `neq` (NULL != 'beleska' → NULL) tiho izbacio
export const NOT_NOTE_FILTER = `type.is.null,type.neq.${NOTE_TYPE}`;

// Vrednosti Postgres enuma `public.status` — moraju se poklapati sa bazom
// (db/follow-up.sql, db/2026-12-1-status.sql). Redosled vodi padajuće liste i redosled u analitici.
export const COMMUNICATION_STATUSES = [
  "Nije kontaktiran",
  "Poslato",
  "Poslati follow up",
  "Poslat follow up",
  "Neuspelo",
  "Dobijen odgovor",
  "Na čekanju",
  "Prihvaćeno",
  "Odbijeno",
] as const;

// Oznake interesovanja se čuvaju u tabeli interest_tags i dodaju iz aplikacije
// (lib/interest-tags.ts). Ove dve su početne — koriste se i dok
// db/2027-01-1-oznake-i-termini.sql još nije pokrenut.
export const INTERESTED_TAG = "Bili zainteresovani";

export const DEFAULT_INTEREST_TAGS: InterestTag[] = [
  { value: INTERESTED_TAG, label: INTERESTED_TAG, color: "pink" },
  {
    value: "Za sledeći projekat",
    label: "Za sledeći projekat",
    color: "indigo",
  },
];

// --- Mejlovi (db/emails.sql) ---

export const EMAIL_STATUSES = [
  "scheduled",
  "sending",
  "sent",
  "failed",
  "cancelled",
] as const;

export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export const EMAIL_STATUS_LABELS: Record<EmailStatus, string> = {
  scheduled: "Zakazan",
  sending: "Šalje se",
  sent: "Poslat",
  failed: "Neuspešan",
  cancelled: "Otkazan",
};

// Fajl ide iz pretraživača pravo u Supabase Storage (potpisani upload), pa
// Vercelov limit tela requesta od 4.5MB nije prepreka; ista vrednost stoji
// kao file_size_limit na bucketu
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

// Base64 kodiranje uveća prilog za oko trećinu, a Gmail odbija poruke preko
// 25MB — 15MB sirovih priloga daje oko 20MB poruke
export const MAX_TOTAL_ATTACHMENT_BYTES = 15 * 1024 * 1024;

export const ATTACHMENTS_BUCKET = "email-attachments";

// Slike nalepljene u telo mejla putuju kao data: URL kroz server akciju, a
// Vercel odbija telo requesta preko 4.5MB — otud ovako postavljene granice.
// Base64 uveća sliku za oko trećinu, pa slika od 1MB zauzme ~1.37M znakova;
// granice u znakovima moraju da to prate, inače se potpis sa logom preuzme
// ali ne može da se sačuva.
export const MAX_INLINE_IMAGE_BYTES = 1024 * 1024;
// Telo = poruka + potpis, pa mora da bude veće od potpisa, a ispod 4.5MB
export const MAX_BODY_CHARS = 3_500_000;
export const MAX_SIGNATURE_CHARS = 1_500_000;

// Koliko unapred sme da se zakaže slanje
export const MAX_SCHEDULE_DAYS = 60;

// --- Follow up (db/follow-up.sql) ---

// Isti opseg kao check ograničenje na app_settings
export const MIN_FOLLOW_UP_DAYS = 1;
export const MAX_FOLLOW_UP_DAYS = 30;
