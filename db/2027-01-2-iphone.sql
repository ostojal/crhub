-- CR HUB, januar 2027 — aplikacija za iPhone (ios/)
--
-- Pokreni u Supabase SQL editoru pre nego što prvi put otvoriš aplikaciju na
-- telefonu. Samo dodaje tabelu, pa postojeća verzija radi i dalje. Skripta je
-- idempotentna.

-- Jedan red je jedan telefon na kom je neko prijavljen u aplikaciju
create table if not exists public.apns_devices (
  id bigint generated always as identity primary key,
  user_id bigint not null references public.users(id) on delete cascade,
  -- Adresa telefona kod Apple-a. Kad se na istom telefonu prijavi druga
  -- osoba, red prelazi na nju
  token text not null unique,
  -- Aplikacija pokrenuta iz Xcode-a prima preko Apple-ovog probnog servera, a
  -- ona iz TestFlight-a preko pravog. Slanje samo utvrdi koji je i upiše ovde
  sandbox boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists apns_devices_user_idx
  on public.apns_devices (user_id);

-- Pristup ide isključivo preko servera (service role)
alter table public.apns_devices enable row level security;

notify pgrst, 'reload schema';
