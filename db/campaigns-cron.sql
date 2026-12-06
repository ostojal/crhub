-- CRHub cron za kampanje — pokreni u Supabase SQL editoru NAKON
-- db/campaigns.sql i nakon što je aplikacija deployovana.
--
-- Jedan poziv svakog minuta: šalje dospele mejlove iz aktivnih kampanja
-- (rotacija naloga, limiti, raspored) i čita nove odgovore iz sandučića
-- povezanih naloga.
--
-- PRE POKRETANJA zameni:
--   YOUR_APP_URL     → npr. https://crhub.vercel.app (bez kose crte na kraju)
--   YOUR_CRON_SECRET → ista vrednost kao CRON_SECRET env var na Vercelu
--
-- Skripta je idempotentna (bezbedno je pokrenuti je više puta).

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('crhub-campaigns')
  where exists (select 1 from cron.job where jobname = 'crhub-campaigns');

select cron.schedule(
  'crhub-campaigns',
  '* * * * *',
  $$
  select net.http_post(
    url := 'YOUR_APP_URL/api/campaigns/process',
    headers := jsonb_build_object(
      'Authorization', 'Bearer YOUR_CRON_SECRET',
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- Provera:
--   select jobname, schedule, active from cron.job;
--   select id, status_code, content, created
--     from net._http_response order by id desc limit 5;
