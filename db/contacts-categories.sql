-- CRHub kategorije partnera — pokreni u Supabase SQL editoru.
-- Skripta je idempotentna (bezbedno je pokrenuti je više puta).
--
-- Kontakt pripada najviše jednoj kategoriji; NULL znači "bez kategorije".

alter table public.contacts
  add column if not exists category text;

-- Prazan string se tretira kao "bez kategorije" (ostale tekst kolone u ovoj
-- tabeli imaju default '', pa se izjednačava sa NULL)
update public.contacts set category = null where category = '';

-- Kategorije se dodaju iz aplikacije (Podešavanja → Kategorije). `value` je
-- trajni ključ koji stoji u contacts.category; naziv i boja se menjaju.
create table if not exists public.contact_categories (
  value text primary key,
  label text not null,
  color text not null default 'slate',
  position integer not null default 0,
  created_at timestamptz not null default now()
);

insert into public.contact_categories (value, label, color, position) values
  ('finansijski', 'Finansijski', 'violet', 1),
  ('naturalni', 'Naturalni', 'teal', 2),
  ('nagradni', 'Nagradni', 'orange', 3)
on conflict (value) do nothing;

-- Fiksna lista (check) zamenjena je vezom na tabelu; brisanje kategorije
-- ostavlja kontakte bez kategorije
alter table public.contacts drop constraint if exists contacts_category_check;
alter table public.contacts drop constraint if exists contacts_category_fkey;
alter table public.contacts add constraint contacts_category_fkey
  foreign key (category) references public.contact_categories (value)
  on update cascade on delete set null;

-- Aplikacija pristupa preko service role ključa
alter table public.contact_categories enable row level security;

create index if not exists contacts_category_idx
  on public.contacts (category);
