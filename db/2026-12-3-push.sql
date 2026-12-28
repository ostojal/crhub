-- CR HUB, decembar 2026 — push obaveštenja na telefonu i računaru
--
-- Pokreni u Supabase SQL editoru POSLE db/2026-12-2-unapredjenja.sql, a PRE
-- deploya nove verzije aplikacije. Samo dodaje tabelu, pa stara verzija radi i
-- dalje. Skripta je idempotentna.

-- Jedan red je jedan uređaj (pretraživač) na kom je neko uključio obaveštenja
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id bigint not null references public.users(id) on delete cascade,
  -- Adresa uređaja kod Apple-a, Google-a… Kad se na istom uređaju prijavi
  -- druga osoba i uključi obaveštenja, red prelazi na nju
  endpoint text not null unique,
  -- Ključevi kojima se sadržaj šifruje samo za taj uređaj
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

-- Pristup ide isključivo preko servera (service role)
alter table public.push_subscriptions enable row level security;

notify pgrst, 'reload schema';
