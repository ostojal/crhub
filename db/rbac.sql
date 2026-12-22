-- CRHub RBAC — pokreni jednom u Supabase SQL editoru (Dashboard → SQL Editor).
-- Skripta je idempotentna (bezbedno je pokrenuti je više puta).
-- Aplikacija radi i bez nje, ali je preporučena kao zaštita na nivou baze.

-- 1) Normalizacija: tekst kolone u users imaju default '', a aplikacija
--    tretira null kao kanonsko "prazno" ("na čekanju" za role)
alter table public.users alter column role drop default;
alter table public.users alter column full_name drop default;

update public.users set role = null where role = '';
update public.users set full_name = null where full_name = '';
update public.users set email = lower(email) where email <> lower(email);

create unique index if not exists users_email_lower_key
  on public.users (lower(email));

-- 2) Dozvoljene uloge (NULL = "na čekanju", bez pristupa)
alter table public.users drop constraint if exists users_role_check;
alter table public.users add constraint users_role_check
  check (role is null or role in ('admin', 'editor', 'user'));

-- 3) Jedan izvršilac po kontaktu (prvo ukloni eventualne duplikate, ostaje
--    najnovija dodela; id je tiebreak za identične timestamp-ove).
--    Posle db/projects.sql pravilo glasi "jedan izvršilac po kontaktu I
--    projektu" — isti kontakt sme da ima različite izvršioce na DigiHack-u i
--    GreenTour-u. Otud provera kolone: skripta ostaje bezbedna za ponovno
--    pokretanje i pre i posle uvođenja projekata.
do $$
begin
  if exists (
    select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'assignments'
        and column_name = 'project_id'
  ) then
    delete from public.assignments a
      using public.assignments b
      where a.contact_id = b.contact_id
        and a.project_id = b.project_id
        and a.id <> b.id
        and (a.assigned_at, a.id) < (b.assigned_at, b.id);

    create unique index if not exists assignments_contact_project_key
      on public.assignments (contact_id, project_id);
  else
    delete from public.assignments a
      using public.assignments b
      where a.contact_id = b.contact_id
        and a.id <> b.id
        and (a.assigned_at, a.id) < (b.assigned_at, b.id);

    create unique index if not exists assignments_contact_id_key
      on public.assignments (contact_id);
  end if;
end $$;

-- 4) Indeksi za upite koje aplikacija koristi
create index if not exists assignments_user_id_idx
  on public.assignments (user_id);

create index if not exists interactions_user_created_idx
  on public.interactions (user_id, created_at desc);

create index if not exists interactions_contact_id_idx
  on public.interactions (contact_id);

create index if not exists contact_status_contact_id_idx
  on public.contact_status (contact_id, updated_at desc);

create index if not exists contacts_company_idx
  on public.contacts (company);

-- 5) Prvi administrator — zameni YOUR_ADMIN_EMAIL svojom adresom (malim
--    slovima) pre pokretanja
update public.users
  set role = 'admin'
  where lower(email) = 'YOUR_ADMIN_EMAIL';

insert into public.users (email, role)
  select 'YOUR_ADMIN_EMAIL', 'admin'
  where not exists (
    select 1 from public.users where lower(email) = 'YOUR_ADMIN_EMAIL'
  );
