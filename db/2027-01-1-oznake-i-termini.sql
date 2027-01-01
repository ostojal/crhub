-- CR HUB, januar 2027
--
-- Pokreni u Supabase SQL editoru PRE deploya nove verzije aplikacije. Stara
-- verzija radi i dalje dok se nova ne postavi.
--
-- Skripta je idempotentna (bezbedno je pokrenuti je više puta).

-- ============================================================
-- 1) Oznake interesovanja se dodaju iz aplikacije
-- ============================================================
-- Isto kao kategorije: `value` je trajni ključ koji stoji u
-- contact_status.interest_tag; naziv i boja se menjaju.
create table if not exists public.interest_tags (
  value text primary key,
  label text not null,
  color text not null default 'slate',
  position integer not null default 0,
  created_at timestamptz not null default now()
);

-- Početne oznake samo dok je tabela prazna, da ponovno pokretanje ne vrati
-- oznaku koju je admin obrisao
insert into public.interest_tags (value, label, color, position)
select * from (values
  ('Bili zainteresovani', 'Bili zainteresovani', 'pink', 1),
  ('Za sledeći projekat', 'Za sledeći projekat', 'indigo', 2)
) as t
where not exists (select 1 from public.interest_tags);

-- Kolona je bila enum (public.tag), pa nova oznaka nije mogla da se upiše
do $$
begin
  if (
    select data_type from information_schema.columns
    where table_schema = 'public' and table_name = 'contact_status'
      and column_name = 'interest_tag'
  ) = 'USER-DEFINED' then
    alter table public.contact_status
      alter column interest_tag type text using interest_tag::text;
  end if;
end
$$;

-- Oznaka koja stoji na kontaktu, a nema je u tabeli
insert into public.interest_tags (value, label, position)
select distinct interest_tag, interest_tag, 100
from public.contact_status
where interest_tag is not null
on conflict (value) do nothing;

-- Brisanje oznake ostavlja kontakte bez oznake
alter table public.contact_status
  drop constraint if exists contact_status_interest_tag_fkey;
alter table public.contact_status
  add constraint contact_status_interest_tag_fkey
  foreign key (interest_tag) references public.interest_tags (value)
  on update cascade on delete set null;

create index if not exists contact_status_interest_tag_idx
  on public.contact_status (interest_tag) where interest_tag is not null;

-- Aplikacija pristupa preko service role ključa
alter table public.interest_tags enable row level security;

-- ============================================================
-- 2) Termin slanja po leadu (datum ili raspon datuma)
-- ============================================================
-- Datumi su kalendarski dani u vremenskoj zoni kampanje. Dok termin važi,
-- sledeći mejl tom leadu ide u tim danima umesto po rasporedu kampanje.
alter table public.campaign_leads
  add column if not exists send_from date,
  add column if not exists send_until date,
  -- Šalje se i danima kada kampanja inače ne šalje (npr. izabrana subota)
  add column if not exists send_any_day boolean not null default false;

alter table public.campaign_leads
  drop constraint if exists campaign_leads_send_range_check;
alter table public.campaign_leads
  add constraint campaign_leads_send_range_check check (
    (send_from is null and send_until is null)
    or (send_from is not null and send_until is not null
      and send_from <= send_until)
  );

create index if not exists campaign_leads_planned_idx
  on public.campaign_leads (campaign_id, next_send_at)
  where status = 'active' and send_from is not null;

-- Provera:
--   select value, label from public.interest_tags order by position;
--   select column_name from information_schema.columns
--     where table_name = 'campaign_leads' and column_name like 'send_%';
