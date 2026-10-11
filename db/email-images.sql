-- CRHub slike u mejlovima — pokreni u Supabase SQL editoru POSLE
-- db/emails.sql. Skripta je idempotentna (bezbedno je pokrenuti je više puta).
--
-- Slike nalepljene u mejl (najčešće logo iz potpisa) stižu kao base64
-- data: URL. Ranije je svaki mejl nosio svoju kopiju, pa je ista slika od
-- ~200 KB bila snimljena hiljadama puta. Sada se svaka slika čuva jednom, po
-- otisku sadržaja, a u telu mejla stoji samo `crhub-img:<hash>`
-- (vidi lib/email/stored-images.ts).

-- 1) Slike. hash = sha256(mime_type || ';' || data) — isto računa aplikacija.
create table if not exists public.email_images (
  hash text primary key,
  mime_type text not null,
  data text not null,
  created_at timestamptz not null default now()
);

-- Aplikacija pristupa preko service role ključa; anon ključ ne vidi ništa
alter table public.email_images enable row level security;

-- 2) Prebacivanje postojećih mejlova. Obrađuje do 200 mejlova po pokretanju
--    da ne bi probio timeout SQL editora — pokreći ovaj blok dok rezultat
--    ne pokaže "preostalo" = 0.
do $$
declare
  row_record record;
  match text[];
  image_hash text;
  new_body text;
begin
  for row_record in
    select id, body from public.emails
    where body like '%data:image/%'
    limit 200
  loop
    new_body := row_record.body;

    for match in
      select regexp_matches(
        row_record.body,
        'src\s*=\s*"(data:(image/[a-z0-9.+-]+);base64,([^"]+))"',
        'gi'
      )
    loop
      image_hash := encode(
        sha256(convert_to(match[2] || ';' || match[3], 'UTF8')),
        'hex'
      );

      insert into public.email_images (hash, mime_type, data)
      values (image_hash, match[2], match[3])
      on conflict (hash) do nothing;

      new_body := replace(new_body, match[1], 'crhub-img:' || image_hash);
    end loop;

    update public.emails set body = new_body where id = row_record.id;
  end loop;
end $$;

select count(*) as preostalo
from public.emails where body like '%data:image/%';

-- 3) Kad je preostalo 0, oslobodi prostor (pokreni ZASEBNO, sam u editoru —
--    VACUUM ne radi unutar transakcije):
--   vacuum full public.emails;
