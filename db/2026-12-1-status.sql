-- CR HUB, decembar 2026 — KORAK 1 od 2
--
-- Pokreni u Supabase SQL editoru (Dashboard → SQL Editor) SAMO ZA SEBE, pa tek
-- onda db/2026-12-2-unapredjenja.sql. Postgres ne dozvoljava da se nova
-- vrednost enuma upotrebi u istoj transakciji u kojoj je dodata.
--
-- Skripta je idempotentna (bezbedno je pokrenuti je više puta).
--
-- "Neuspelo" — mejl iz aplikacije nije otišao ili nije isporučen. Upisuje ga
-- aplikacija; sledeći uspešan mejl ga sam pomera dalje.
alter type public.status add value if not exists 'Neuspelo' after 'Poslat follow up';

-- Provera:
--   select unnest(enum_range(null::public.status));  -- 9 vrednosti
