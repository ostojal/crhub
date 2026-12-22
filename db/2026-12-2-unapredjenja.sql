-- CR HUB, decembar 2026 — KORAK 2 od 2
--
-- Pokreni u Supabase SQL editoru POSLE db/2026-12-1-status.sql, a PRE deploya
-- nove verzije aplikacije. Sve izmene samo dodaju kolone i tabele, pa stara
-- verzija aplikacije radi i dalje dok se nova ne postavi.
--
-- Skripta je idempotentna (bezbedno je pokrenuti je više puta).

-- ============================================================
-- 1) Korpa: obrisan kontakt se sklanja, a ne briše
-- ============================================================
alter table public.contacts
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by text;

create index if not exists contacts_active_company_idx
  on public.contacts (company, id) where deleted_at is null;

create index if not exists contacts_deleted_idx
  on public.contacts (deleted_at desc) where deleted_at is not null;

-- ============================================================
-- 2) Firme kao poseban zapis
-- ============================================================
create table if not exists public.companies (
  id bigint generated always as identity primary key,
  name text not null check (btrim(name) <> ''),
  website text,
  city text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- "Firma" i " firma" su ista firma
create unique index if not exists companies_name_key
  on public.companies (lower(btrim(name)));

alter table public.contacts
  add column if not exists company_id bigint
    references public.companies(id) on delete set null;

create index if not exists contacts_company_id_idx
  on public.contacts (company_id) where company_id is not null;

-- Naziv firme na kontaktu ostaje običan tekst (tako ga upisuju forma, uvoz i
-- kampanje), a veza ka firmi se održava ovde. Zato radi i sa starom verzijom
-- aplikacije i ne može da se zaboravi ni na jednom mestu.
create or replace function public.link_contact_company()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.company is null or btrim(new.company) = '' then
    new.company_id := null;
    return new;
  end if;

  insert into public.companies (name)
  values (btrim(new.company))
  on conflict ((lower(btrim(name)))) do nothing;

  select id into new.company_id
  from public.companies
  where lower(btrim(name)) = lower(btrim(new.company));

  return new;
end;
$$;

drop trigger if exists contacts_link_company on public.contacts;
create trigger contacts_link_company
  before insert or update of company on public.contacts
  for each row execute function public.link_contact_company();

-- Postojeći kontakti: napravi firme i poveži ih
insert into public.companies (name)
select min(btrim(company))
from public.contacts
where company is not null and btrim(company) <> ''
group by lower(btrim(company))
on conflict ((lower(btrim(name)))) do nothing;

update public.contacts c
set company_id = f.id
from public.companies f
where c.company_id is null
  and c.company is not null
  and lower(btrim(c.company)) = lower(btrim(f.name));

-- Partnerstvo: firma na jednom projektu — faza i vrednost (kanban tabla)
create table if not exists public.partnerships (
  id bigint generated always as identity primary key,
  project_id bigint not null references public.projects(id) on delete cascade,
  company_id bigint not null references public.companies(id) on delete cascade,
  stage text not null default 'potential'
    check (stage in ('potential', 'contacted', 'negotiation', 'won', 'lost')),
  value numeric(14, 2) check (value is null or value >= 0),
  currency text not null default 'EUR' check (currency in ('EUR', 'RSD')),
  notes text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, company_id)
);

create index if not exists partnerships_stage_idx
  on public.partnerships (project_id, stage, updated_at desc);

-- ============================================================
-- 3) Zadaci sa datumom i dnevni pregled
-- ============================================================
create table if not exists public.tasks (
  id bigint generated always as identity primary key,
  project_id bigint not null references public.projects(id) on delete cascade,
  contact_id bigint references public.contacts(id) on delete cascade,
  -- Kome je zadatak dodeljen
  user_id bigint not null references public.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  notes text,
  due_date date not null,
  done_at timestamptz,
  created_by bigint references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists tasks_open_idx
  on public.tasks (user_id, due_date) where done_at is null;

create index if not exists tasks_contact_idx
  on public.tasks (contact_id) where contact_id is not null;

alter table public.users
  -- Dnevni pregled mejlom; svako ga sam uključuje na strani Zadaci
  add column if not exists daily_digest boolean not null default false,
  -- Dan (po beogradskom vremenu) za koji je pregled već poslat
  add column if not exists last_digest_on date;

-- ============================================================
-- 4) Obaveštenja u aplikaciji
-- ============================================================
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id bigint not null references public.users(id) on delete cascade,
  kind text not null
    check (kind in ('reply', 'bounce', 'account', 'gmail', 'send_failed', 'task')),
  title text not null,
  body text,
  href text,
  -- Isti događaj se istoj osobi javlja jednom
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists notifications_dedupe_key
  on public.notifications (user_id, dedupe_key);

create index if not exists notifications_user_idx
  on public.notifications (user_id, created_at desc);

-- Kada se koji cron posao poslednji put javio
create table if not exists public.cron_heartbeats (
  name text primary key check (name in ('emails', 'campaigns')),
  last_run_at timestamptz not null default now(),
  last_error text
);

-- ============================================================
-- 5) Istorija izmena
-- ============================================================
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  project_id bigint references public.projects(id) on delete set null,
  -- Namerno bez stranog ključa: trag ostaje i kad se kontakt trajno obriše
  contact_id bigint,
  company_id bigint,
  -- Mejl korisnika, adresa naloga kampanje ili "sistem"
  actor text not null,
  action text not null,
  -- Na šta se odnosi, npr. ime kontakta u trenutku izmene
  subject text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_log_created_idx
  on public.audit_log (created_at desc);

create index if not exists audit_log_contact_idx
  on public.audit_log (contact_id, created_at desc) where contact_id is not null;

-- ============================================================
-- 6) Slanje: pokušaji, ograničenja, ponovno pokretanje niza
-- ============================================================
alter table public.emails
  -- Šablon iz kog je mejl napisan (za uspešnost šablona u analitici)
  add column if not exists template_id bigint
    references public.email_templates(id) on delete set null,
  -- Koliko puta je slanje već odloženo zbog privremene greške
  add column if not exists attempts integer not null default 0,
  -- Krug niza kampanje: "Kreni ispočetka" otvara novi krug
  add column if not exists campaign_round integer not null default 1;

create index if not exists emails_template_idx
  on public.emails (template_id) where template_id is not null;

alter table public.campaign_leads
  add column if not exists round integer not null default 1;

-- Isti korak se istom leadu ne šalje dvaput U ISTOM KRUGU. Zamenjuje
-- emails_lead_step_key, zbog kog "Kreni ispočetka" nije slao ništa.
create unique index if not exists emails_lead_round_step_key
  on public.emails (campaign_lead_id, campaign_round, campaign_step)
  where campaign_lead_id is not null and status in ('sending', 'sent');

drop index if exists public.emails_lead_step_key;

alter table public.email_accounts
  -- Poslednje USPEŠNO čitanje sandučeta: posle prekida se čita odavde, pa se
  -- odgovori ne gube bez obzira koliko je prekid trajao
  add column if not exists last_sync_ok_at timestamptz,
  -- Uzastopna "previše zahteva" od provajdera; svako produžava pauzu
  add column if not exists rate_limit_hits integer not null default 0,
  add column if not exists rate_limited_until timestamptz;

update public.email_accounts
  set last_sync_ok_at = last_synced_at
  where last_sync_ok_at is null
    and last_synced_at is not null
    and last_sync_error is null;

-- Brojanje i podsetnici do 5000 kontakata
create index if not exists emails_project_sent_idx
  on public.emails (project_id, id) where status = 'sent';

create index if not exists contact_status_project_contact_idx
  on public.contact_status (project_id, contact_id, updated_at desc);

-- ============================================================
-- 7) Spajanje duplikata i preimenovanje firme
-- ============================================================
-- U bazi, a ne u aplikaciji: ili prođe sve ili ništa.

-- Prebacuje sve sa kontakata p_remove na kontakt p_keep: istoriju, mejlove,
-- zadatke, odgovore, dodele, statuse i učešće u kampanjama. Prazna polja se
-- popunjavaju iz duplikata. Duplikati idu u korpu.
create or replace function public.merge_contacts(
  p_keep bigint, p_remove bigint[], p_actor text
) returns void
language plpgsql
set search_path = public
as $$
declare
  v_remove bigint[];
  v_rank text[] := array[
    'Nije kontaktiran', 'Neuspelo', 'Poslato', 'Poslati follow up',
    'Poslat follow up', 'Na čekanju', 'Dobijen odgovor', 'Odbijeno',
    'Prihvaćeno'
  ];
begin
  select array_agg(id order by id) into v_remove
  from (
    select id from contacts
    where id = any(p_remove) and id <> p_keep and deleted_at is null
    for update
  ) d;
  perform 1 from contacts
    where id = p_keep and deleted_at is null for update;
  if not found or v_remove is null then
    raise exception 'merge_contacts: kontakt ne postoji';
  end if;

  update contacts k set
    first_name = coalesce(nullif(btrim(k.first_name), ''), r.first_name, ''),
    last_name = coalesce(nullif(btrim(k.last_name), ''), r.last_name, ''),
    company = coalesce(nullif(btrim(k.company), ''), r.company),
    job_title = coalesce(nullif(btrim(k.job_title), ''), r.job_title),
    email = coalesce(nullif(btrim(k.email), ''), r.email),
    phone = coalesce(nullif(btrim(k.phone), ''), r.phone),
    mobile_phone = coalesce(nullif(btrim(k.mobile_phone), ''), r.mobile_phone),
    city = coalesce(nullif(btrim(k.city), ''), r.city),
    category = coalesce(k.category, r.category),
    gender = coalesce(k.gender, r.gender),
    vocative = coalesce(k.vocative, r.vocative),
    notes = nullif(concat_ws(E'\n', nullif(btrim(k.notes), ''), r.notes), '')
  from (
    select
      (array_remove(array_agg(nullif(btrim(first_name), '') order by id), null))[1] as first_name,
      (array_remove(array_agg(nullif(btrim(last_name), '') order by id), null))[1] as last_name,
      (array_remove(array_agg(nullif(btrim(company), '') order by id), null))[1] as company,
      (array_remove(array_agg(nullif(btrim(job_title), '') order by id), null))[1] as job_title,
      (array_remove(array_agg(nullif(btrim(email), '') order by id), null))[1] as email,
      (array_remove(array_agg(nullif(btrim(phone), '') order by id), null))[1] as phone,
      (array_remove(array_agg(nullif(btrim(mobile_phone), '') order by id), null))[1] as mobile_phone,
      (array_remove(array_agg(nullif(btrim(city), '') order by id), null))[1] as city,
      (array_remove(array_agg(category order by id), null))[1] as category,
      (array_remove(array_agg(gender order by id), null))[1] as gender,
      (array_remove(array_agg(vocative order by id), null))[1] as vocative,
      -- Ista beleška se ne ponavlja
      string_agg(distinct nullif(btrim(notes), ''), E'\n') filter (
        where btrim(notes) is distinct from
          (select btrim(notes) from contacts where id = p_keep)
      ) as notes
    from contacts where id = any(v_remove)
  ) r
  where k.id = p_keep;

  update interactions set contact_id = p_keep where contact_id = any(v_remove);
  update emails set contact_id = p_keep where contact_id = any(v_remove);
  update tasks set contact_id = p_keep where contact_id = any(v_remove);
  update inbox_messages set contact_id = p_keep where contact_id = any(v_remove);

  -- Dodela: jedna po projektu; prednost ima ona koju kontakt već ima
  delete from assignments a
  where a.contact_id = any(v_remove)
    and exists (
      select 1 from assignments b
      where b.project_id = a.project_id
        and (b.contact_id = p_keep
          or (b.contact_id = any(v_remove) and b.id < a.id))
    );
  update assignments set contact_id = p_keep where contact_id = any(v_remove);

  -- Status: po projektu ostaje onaj koji je najdalje odmakao
  with ranked as (
    select id, row_number() over (
      partition by project_id
      order by coalesce(array_position(v_rank, communication_status::text), 0) desc,
        updated_at desc, id desc
    ) as place
    from contact_status
    where contact_id = p_keep or contact_id = any(v_remove)
  )
  delete from contact_status s using ranked r
  where s.id = r.id and r.place > 1;
  update contact_status set contact_id = p_keep where contact_id = any(v_remove);

  -- U svakoj kampanji najviše jedan lead po kontaktu; višak se zaustavlja
  update campaign_leads l set contact_id = p_keep
  where l.contact_id = any(v_remove)
    and not exists (
      select 1 from campaign_leads o
      where o.campaign_id = l.campaign_id
        and (o.contact_id = p_keep
          or (o.contact_id = any(v_remove) and o.id < l.id))
    );
  update campaign_leads
    set status = 'paused', last_error = 'Kontakt je spojen sa duplikatom.'
    where contact_id = any(v_remove) and status = 'active';

  update contacts
    set deleted_at = now(), deleted_by = p_actor
    where id = any(v_remove);
end;
$$;

-- Prebacuje kontakte i partnerstva sa firmi p_remove na firmu p_keep
create or replace function public.merge_companies(
  p_keep bigint, p_remove bigint[]
) returns void
language plpgsql
set search_path = public
as $$
declare
  v_name text;
  v_remove bigint[] := array_remove(p_remove, p_keep);
  v_rank text[] := array['potential', 'contacted', 'lost', 'negotiation', 'won'];
begin
  select name into v_name from companies where id = p_keep for update;
  if v_name is null or coalesce(cardinality(v_remove), 0) = 0 then
    raise exception 'merge_companies: firma ne postoji';
  end if;

  update companies k set
    website = coalesce(k.website, r.website),
    city = coalesce(k.city, r.city),
    notes = nullif(concat_ws(E'\n', k.notes, r.notes), ''),
    updated_at = now()
  from (
    select
      (array_remove(array_agg(website order by id), null))[1] as website,
      (array_remove(array_agg(city order by id), null))[1] as city,
      string_agg(notes, E'\n' order by id) as notes
    from companies where id = any(v_remove)
  ) r
  where k.id = p_keep;

  -- Po projektu ostaje partnerstvo u najdaljoj fazi; vrednost i beleška se
  -- preuzimaju iz ostalih ako ih ono nema
  with all_rows as (
    select *, row_number() over (
      partition by project_id
      order by array_position(v_rank, stage) desc,
        (company_id = p_keep) desc, updated_at desc
    ) as place
    from partnerships
    where company_id = p_keep or company_id = any(v_remove)
  ),
  filled as (
    select w.id, o.value, o.currency, o.notes
    from all_rows w
    left join lateral (
      select
        (array_agg(x.value order by x.place) filter (where x.value is not null))[1] as value,
        (array_agg(x.currency order by x.place) filter (where x.value is not null))[1] as currency,
        string_agg(x.notes, E'\n' order by x.place) as notes
      from all_rows x
      where x.project_id = w.project_id and x.place > 1
    ) o on true
    where w.place = 1
  ),
  updated as (
    update partnerships p set
      value = coalesce(p.value, f.value),
      currency = case
        when p.value is null and f.value is not null then f.currency
        else p.currency end,
      notes = nullif(concat_ws(E'\n', p.notes, f.notes), '')
    from filled f where p.id = f.id
    returning p.id
  )
  delete from partnerships p using all_rows a
  where p.id = a.id and a.place > 1;
  update partnerships set company_id = p_keep where company_id = any(v_remove);

  -- Okidač na kontaktima sam postavlja company_id po nazivu
  update contacts set company = v_name where company_id = any(v_remove);
  delete from companies where id = any(v_remove);
end;
$$;

-- Novi naziv firme upisuje se i na sve njene kontakte
create or replace function public.rename_company(p_id bigint, p_name text)
returns void
language plpgsql
set search_path = public
as $$
begin
  update companies set name = btrim(p_name), updated_at = now() where id = p_id;
  update contacts set company = btrim(p_name) where company_id = p_id;
end;
$$;

-- Funkcije sme da pozove samo server aplikacije
do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.merge_contacts(bigint, bigint[], text)',
    'public.merge_companies(bigint, bigint[])',
    'public.rename_company(bigint, text)'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', f, r);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end;
$$;

-- ============================================================
-- 8) Pristup
-- ============================================================
-- Aplikacija pristupa preko service role ključa, koji RLS preskače; anon
-- ključ bez polisa ne vidi ništa.
alter table public.companies enable row level security;
alter table public.partnerships enable row level security;
alter table public.tasks enable row level security;
alter table public.notifications enable row level security;
alter table public.cron_heartbeats enable row level security;
alter table public.audit_log enable row level security;

-- PostgREST odmah vidi nove kolone i tabele
notify pgrst, 'reload schema';

-- Provera:
--   select count(*) from public.companies;
--   select count(*) from public.contacts
--     where company <> '' and company_id is null;            -- 0
--   -- Tabele kojima RLS NIJE uključen (treba da bude prazno):
--   select relname from pg_class c join pg_namespace n on n.oid = relnamespace
--     where n.nspname = 'public' and relkind = 'r' and not relrowsecurity;
