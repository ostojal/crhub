-- CRHub follow up kao odgovor — pokreni u Supabase SQL editoru POSLE
-- db/emails.sql. Skripta je idempotentna (bezbedno je pokrenuti je više puta).
--
-- Follow up se šalje kao odgovor („Re:") na prethodni mejl istom kontaktu,
-- pa ga i pošiljalac i primalac vide u istoj niti, a ne kao zaseban mejl.

-- 1) Mejl na koji se odgovara. on delete set null: brisanjem prethodnog
--    mejla follow up ostaje, samo se šalje kao zaseban mejl.
alter table public.emails
  add column if not exists reply_to_email_id bigint
    references public.emails(id) on delete set null;

-- 2) Gmail nit u koju je mejl otišao (vraća je Gmail pri slanju). Sledeći
--    follow up ide u istu nit.
alter table public.emails
  add column if not exists gmail_thread_id text;

-- Kompozer traži poslednji poslat mejl kontaktu
create index if not exists emails_contact_sent_idx
  on public.emails (contact_id, sent_at desc) where status = 'sent';
