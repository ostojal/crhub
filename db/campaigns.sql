-- CRHub kampanje (Instantly-style) — pokreni u Supabase SQL editoru POSLE
-- db/emails.sql, db/email-threads.sql i db/projects.sql.
-- Skripta je idempotentna (bezbedno je pokrenuti je više puta).
--
-- Pokreni je PRE deploya nove verzije aplikacije: stranica Mejlovi već
-- filtrira po koloni emails.campaign_id koju ova skripta dodaje.
--
-- Cron koji šalje kampanje i čita odgovore je u db/campaigns-cron.sql.

-- ============================================================
-- 1) Email nalozi za slanje (Gmail preko OAuth-a ili bilo koji SMTP/IMAP)
-- ============================================================
-- Nalozi su zajednički za tim (ne pripadaju projektu). Lozinke i refresh
-- token su AES-256-GCM šifrovani u aplikaciji (lib/email/crypto.ts).
create table if not exists public.email_accounts (
  id bigint generated always as identity primary key,
  email text not null,
  from_name text,
  provider text not null check (provider in ('gmail', 'smtp')),

  -- provider = 'gmail'
  refresh_token_enc text,
  -- Dozvole koje je Google stvarno odobrio (gmail.readonly je potreban za
  -- čitanje odgovora)
  google_scopes text,

  -- provider = 'smtp'
  smtp_host text,
  smtp_port integer,
  smtp_secure boolean,
  smtp_user text,
  smtp_pass_enc text,
  imap_host text,
  imap_port integer,
  imap_secure boolean,
  imap_user text,
  imap_pass_enc text,

  -- Ograničenja slanja
  daily_limit integer not null default 30 check (daily_limit between 1 and 2000),
  -- Razmak između dva mejla sa ovog naloga: svaki put nasumično između
  -- min i max (max je dodat u odeljku 6), da slanje ne izgleda mašinski
  min_interval_minutes integer not null default 5
    check (min_interval_minutes between 1 and 240),
  -- Postepeno podizanje dnevnog limita za nove naloge/domene
  ramp_up boolean not null default false,
  signature text,

  status text not null default 'active'
    check (status in ('active', 'paused', 'broken')),
  last_error text,
  last_sent_at timestamptz,
  -- Atomska rezervacija naloga: cron šalje samo ako je ovo prošlo
  next_available_at timestamptz not null default now(),

  -- Čitanje odgovora
  imap_uidvalidity bigint,
  imap_last_uid bigint,
  last_synced_at timestamptz,
  last_sync_error text,

  created_by bigint references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists email_accounts_email_key
  on public.email_accounts (lower(email));

-- ============================================================
-- 2) Kampanje
-- ============================================================
create table if not exists public.campaigns (
  id bigint generated always as identity primary key,
  project_id bigint not null references public.projects(id),
  name text not null,
  status text not null default 'draft'
    check (status in ('draft', 'active', 'paused', 'completed')),

  -- Raspored slanja, u vremenskoj zoni kampanje
  timezone text not null default 'Europe/Belgrade',
  -- ISO dani: 1 = ponedeljak … 7 = nedelja
  send_days integer[] not null default '{1,2,3,4,5}',
  -- Minuti od ponoći, npr. 540 = 09:00
  window_start integer not null default 540
    check (window_start between 0 and 1439),
  window_end integer not null default 1020
    check (window_end between 1 and 1440),

  -- Najviše mejlova dnevno iz cele kampanje (svi nalozi zajedno)
  daily_limit integer not null default 100
    check (daily_limit between 1 and 10000),
  -- Najviše novih leadova (prvi korak) dnevno; null = bez posebnog limita
  new_leads_daily_limit integer check (new_leads_daily_limit between 1 and 10000),

  stop_on_reply boolean not null default true,
  -- Automatski odgovor („van kancelarije”) podrazumevano NE zaustavlja niz
  stop_on_auto_reply boolean not null default false,
  track_opens boolean not null default false,
  track_clicks boolean not null default false,
  -- Link za odjavu je opcija za masovno slanje; običan poslovni mejl ga
  -- nema (vidi i odeljak 6)
  unsubscribe_link boolean not null default false,

  created_by bigint references public.users(id) on delete set null,
  started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists campaigns_project_idx
  on public.campaigns (project_id, created_at desc);

-- Koraci niza (prvi mejl + follow up-ovi). Svaki korak ima jednu ili više
-- varijanti (A/B test): [{"subject": "...", "body": "<p>...</p>"}, ...]
create table if not exists public.campaign_steps (
  id bigint generated always as identity primary key,
  campaign_id bigint not null references public.campaigns(id) on delete cascade,
  position integer not null check (position >= 1),
  -- Koliko dana posle prethodnog koraka (za prvi korak se ne koristi)
  delay_days integer not null default 3 check (delay_days between 0 and 365),
  -- Follow up kao odgovor u istoj niti („Re: …”) umesto novog mejla
  same_thread boolean not null default true,
  variants jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, position)
);

-- Nalozi sa kojih kampanja šalje (rotacija)
create table if not exists public.campaign_accounts (
  campaign_id bigint not null references public.campaigns(id) on delete cascade,
  account_id bigint not null references public.email_accounts(id) on delete cascade,
  primary key (campaign_id, account_id)
);

-- Leadovi kampanje. Lead je uvek postojeći kontakt (CSV import pravi
-- kontakte koji ne postoje), pa sve ostaje povezano sa CRM-om.
create table if not exists public.campaign_leads (
  id bigint generated always as identity primary key,
  campaign_id bigint not null references public.campaigns(id) on delete cascade,
  contact_id bigint not null references public.contacts(id) on delete cascade,
  email text not null,
  status text not null default 'active'
    check (status in ('active', 'paused', 'completed', 'replied', 'bounced',
                      'unsubscribed', 'error')),
  -- Pozicija sledećeg koraka koji treba poslati
  next_step integer not null default 1,
  next_send_at timestamptz not null default now(),
  -- Nalog sa kog je otišao prvi mejl — follow up ide sa istog naloga
  account_id bigint references public.email_accounts(id) on delete set null,
  last_sent_at timestamptz,
  replied_at timestamptz,
  attempts integer not null default 0,
  last_error text,
  -- Dodatne kolone iz CSV-a, za {{placeholder}} u tekstu
  custom_fields jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (campaign_id, contact_id)
);

create index if not exists campaign_leads_due_idx
  on public.campaign_leads (campaign_id, next_send_at)
  where status = 'active';

create index if not exists campaign_leads_contact_idx
  on public.campaign_leads (contact_id);

create index if not exists campaign_leads_email_idx
  on public.campaign_leads (lower(email));

-- ============================================================
-- 3) Mejlovi kampanja idu u postojeću tabelu emails
-- ============================================================
alter table public.emails
  add column if not exists campaign_id bigint
    references public.campaigns(id) on delete set null,
  add column if not exists campaign_lead_id bigint
    references public.campaign_leads(id) on delete set null,
  add column if not exists campaign_step integer,
  add column if not exists step_variant smallint,
  add column if not exists account_id bigint
    references public.email_accounts(id) on delete set null,
  -- RFC Message-ID koji je primalac dobio; po njemu se prepoznaje odgovor
  add column if not exists message_id text,
  -- Nasumičan token za praćenje otvaranja/klikova i link za odjavu
  add column if not exists tracking_token text,
  add column if not exists opened_at timestamptz,
  add column if not exists open_count integer not null default 0,
  add column if not exists clicked_at timestamptz,
  add column if not exists click_count integer not null default 0,
  add column if not exists replied_at timestamptz,
  add column if not exists bounced_at timestamptz,
  -- Kada je poslednji put proverena Gmail nit (odgovori na ručne mejlove)
  add column if not exists reply_checked_at timestamptz;

create unique index if not exists emails_tracking_token_key
  on public.emails (tracking_token) where tracking_token is not null;

create index if not exists emails_campaign_idx
  on public.emails (campaign_id, sent_at desc) where campaign_id is not null;

create index if not exists emails_account_sent_idx
  on public.emails (account_id, sent_at desc) where account_id is not null;

create index if not exists emails_message_id_idx
  on public.emails (message_id) where message_id is not null;

create index if not exists emails_gmail_thread_idx
  on public.emails (gmail_thread_id) where gmail_thread_id is not null;

-- Isti korak se istom leadu ne sme poslati dvaput (ni kad se dva cron
-- poziva preklope)
-- (db/2026-12-2-unapredjenja.sql ga zamenjuje indeksom po krugu niza, pa se
-- posle nje ovde više ne pravi)
do $$
begin
  if to_regclass('public.emails_lead_round_step_key') is null then
    create unique index if not exists emails_lead_step_key
      on public.emails (campaign_lead_id, campaign_step)
      where campaign_lead_id is not null and status in ('sending', 'sent');
  end if;
end
$$;

-- ============================================================
-- 4) Primljeni odgovori (Unibox)
-- ============================================================
-- Čuvaju se samo poruke koje su odgovor na mejl iz aplikacije (ili
-- obaveštenje o neisporučenom mejlu) — ostatak sandučeta se ne kopira.
create table if not exists public.inbox_messages (
  id bigint generated always as identity primary key,
  -- Nalog kampanje; null kad je odgovor stigao na lični Gmail korisnika.
  -- Brisanjem naloga odgovori ostaju u Unibox-u.
  account_id bigint references public.email_accounts(id) on delete set null,
  user_id bigint references public.users(id) on delete cascade,
  project_id bigint references public.projects(id) on delete set null,
  campaign_id bigint references public.campaigns(id) on delete set null,
  campaign_lead_id bigint references public.campaign_leads(id) on delete set null,
  contact_id bigint references public.contacts(id) on delete set null,
  -- Mejl na koji je ovo odgovor
  email_id bigint references public.emails(id) on delete set null,
  -- Id poruke kod provajdera (Gmail id ili "<uidvalidity>:<uid>" za IMAP)
  provider_id text not null,
  gmail_thread_id text,
  message_id text,
  in_reply_to text,
  from_email text not null,
  from_name text,
  to_email text,
  subject text,
  snippet text,
  body_text text,
  body_html text,
  kind text not null default 'reply'
    check (kind in ('reply', 'auto_reply', 'bounce')),
  label text check (label in ('interested', 'not_interested', 'meeting',
                              'out_of_office', 'wrong_person', 'later')),
  is_read boolean not null default false,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create unique index if not exists inbox_messages_provider_key
  on public.inbox_messages (coalesce(account_id, 0), coalesce(user_id, 0), provider_id);

create index if not exists inbox_messages_received_idx
  on public.inbox_messages (received_at desc);

create index if not exists inbox_messages_lead_idx
  on public.inbox_messages (campaign_lead_id);

create index if not exists inbox_messages_contact_idx
  on public.inbox_messages (contact_id);

-- ============================================================
-- 5) Lista blokiranih adresa i domena (odjave, neisporučivo, ručno)
-- ============================================================
create table if not exists public.email_blocklist (
  id bigint generated always as identity primary key,
  -- "ime@firma.rs" ili "firma.rs" (ceo domen)
  value text not null,
  reason text not null default 'manual'
    check (reason in ('manual', 'unsubscribe', 'bounce')),
  created_by text,
  created_at timestamptz not null default now()
);

create unique index if not exists email_blocklist_value_key
  on public.email_blocklist (lower(value));

-- ============================================================
-- 6) Dopune (bezbedno i ako je skripta već ranije pokrenuta)
-- ============================================================
-- Nasumičan razmak "od–do" minuta između dva mejla sa istog naloga
alter table public.email_accounts
  add column if not exists max_interval_minutes integer
    check (max_interval_minutes between 1 and 240);
update public.email_accounts
  set max_interval_minutes = greatest(min_interval_minutes,
    ceil(min_interval_minutes * 1.5)::integer)
  where max_interval_minutes is null;

-- Kampanje: odjava podrazumevano isključena, opcija "samo tekst"
alter table public.campaigns
  alter column unsubscribe_link set default false;
alter table public.campaigns
  add column if not exists text_only boolean not null default false;

-- Oslovljavanje: ručno podešen pol i oblik imena u vokativu (bez njih se
-- pogađa po imenu — "Poštovani Predraže", "Poštovana Ljubice")
alter table public.contacts
  add column if not exists gender text check (gender in ('m', 'f')),
  add column if not exists vocative text;

-- Postepeno zagrevanje: od koliko mejlova dnevno kreće i za koliko raste
alter table public.email_accounts
  add column if not exists ramp_start integer not null default 5
    check (ramp_start between 1 and 2000),
  add column if not exists ramp_step integer not null default 3
    check (ramp_step between 1 and 2000),
  -- Zagrevanje se broji od trenutka uključivanja, ne od dodavanja naloga
  add column if not exists ramp_started_at timestamptz;
update public.email_accounts
  set ramp_started_at = created_at
  where ramp_up and ramp_started_at is null;

-- Aplikacija pristupa preko service role ključa; anon ključ ne vidi ništa
-- (u email_accounts su šifrovane lozinke i tokeni)
alter table public.email_accounts enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_steps enable row level security;
alter table public.campaign_accounts enable row level security;
alter table public.campaign_leads enable row level security;
alter table public.inbox_messages enable row level security;
alter table public.email_blocklist enable row level security;

-- Provera:
--   select count(*) from public.email_accounts;
--   select count(*) from public.campaigns;
--   select column_name from information_schema.columns
--     where table_name = 'emails' and column_name = 'campaign_id';
