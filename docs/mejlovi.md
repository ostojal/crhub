# Slanje mejlova iz aplikacije (Gmail API)

Korisnik otvara kompozer sa dugmeta **Kontaktiraj**, bira šablon za naslov i
telo, CC/BCC sa liste koju održava admin i priloge koje je admin otpremio.
Mejl ide sa njegovog Gmail naloga — odmah ili zakazano — i automatski se
evidentira kao kontaktiranje, pa ga postojeća analitika hvata bez izmena.

Ručno evidentiranje (pozivi, LinkedIn, mejlovi poslati van aplikacije) ostaje
kao sekundarno dugme **Evidentiraj**.

## 1. Google Cloud

Sve se radi u **istom projektu** u kom već postoji OAuth klijent za prijavu.

1. **Uključi Gmail API**
   APIs & Services → Library → _Gmail API_ → **Enable**.
   Ništa drugo se ne uključuje — bez service account-a, bez Pub/Sub-a.

2. **OAuth consent screen**
   - Dodaj scope-ove `https://www.googleapis.com/auth/gmail.send` (_sensitive_)
     i `https://www.googleapis.com/auth/gmail.metadata` (_restricted_; zaglavlja
     u nitima poslatih mejlova, za prepoznavanje odgovora). Ako se koriste
     nalozi za kampanje, treba i `https://www.googleapis.com/auth/gmail.readonly`
     (_restricted_, vidi `docs/kampanje.md`).
   - Kad se spisak dozvola promeni, uskladi i politiku privatnosti
     (`app/privatnost/page.tsx`) i javnu početnu (`components/landing.tsx`).
   - **Objavi aplikaciju u Production** (dugme _Publish app_).
     ⚠️ Ovo je važno: u _Testing_ modu Google gasi refresh tokene posle 7 dana,
     pa bi svima veza pucala jednom nedeljno.
   - Pošto aplikacija nije prošla Google verifikaciju, pri povezivanju naloga
     se javlja ekran „Google hasn't verified this app” → _Advanced_ →
     _Go to … (unsafe)_. To je očekivano i bezbedno za interni tim
     (ograničenje neverifikovanih aplikacija je 100 korisnika).

3. **Credentials → postojeći OAuth 2.0 Client ID**
   U _Authorized redirect URIs_ dodaj:

   ```
   http://localhost:3000/api/google/callback
   https://<prod-domen>/api/google/callback
   ```

   Postojeći `…/api/auth/callback/google` (prijava) ostaje netaknut — tok
   prijave se ne menja.

4. **Ako tražiš verifikaciju aplikacije** (Google to traži za _sensitive_
   scope kad se aplikacija objavi), u _Branding_ / _OAuth consent screen_
   podesi:
   - _App name_: **CR HUB** — mora se poklapati sa imenom na stranici
     (`APP_NAME` u `lib/constants.ts`).
   - _Application home page_: `https://<prod-domen>/`
   - _Application privacy policy link_: `https://<prod-domen>/privatnost`

   Obe stranice su namerno **javne** (vidi `PUBLIC_PATHS` u `proxy.ts`) —
   Google-ov recenzent nije prijavljen, pa bi iza prijave video samo ekran za
   login i odbio verifikaciju. Domen još treba potvrditi u Google Search
   Console-u pod istim nalogom.

## 2. Supabase

U SQL editoru pokreni redom:

1. `db/emails.sql` — tabele (`google_tokens`, `email_templates`,
   `attachment_templates`, `cc_bcc_options`, `emails`) i privatni Storage
   bucket `email-attachments`.
2. `db/emails-v2.sql` — potpis po korisniku (`users.email_signature`) i limit
   priloga podignut na 10MB.
3. `db/email-cron.sql` — cron koji svakog minuta poziva aplikaciju da pošalje
   dospele zakazane mejlove. **Pre pokretanja zameni** `YOUR_APP_URL` i
   `YOUR_CRON_SECRET` u fajlu. Pokreni tek kad je aplikacija deployovana.
4. `db/follow-up.sql` — statusi za follow up i tabela `app_settings`. Fajl ima
   dva odeljka koja se pokreću **odvojeno**: prvo dva `alter type`, pa tek onda
   ostatak. Postgres ne dozvoljava da se nova vrednost enuma upotrebi u istoj
   transakciji u kojoj je dodata.
5. `db/projects.sql` — deli podatke po projektima (šabloni, prilozi, mejlovi i
   istorija dobijaju `project_id`). Vidi `docs/projekti.md`.
6. `db/campaigns.sql` — kampanje i Inbox. Vidi `docs/kampanje.md`.
7. `db/2026-12-1-status.sql`, pa **posebno** `db/2026-12-2-unapredjenja.sql`.
   Vidi `docs/rad-u-crm.md`.
8. `db/2026-12-3-push.sql` — obaveštenja na telefonu. Vidi
   `docs/rad-u-crm.md`.
9. `db/2027-01-1-oznake-i-termini.sql` — oznake interesovanja koje se dodaju iz
   aplikacije i termin slanja po leadu. Vidi `docs/rad-u-crm.md` i
   `docs/kampanje.md`.

Sve skripte su idempotentne.

## 3. Env varovi

Uz postojeće, dodaj (lokalno u `.env.local`, na Vercelu u Project Settings →
Environment Variables):

| Var                    | Šta je                                            | Kako se pravi                                          |
| ---------------------- | ------------------------------------------------- | ------------------------------------------------------ |
| `APP_URL`              | osnovni URL aplikacije, bez kose crte na kraju    | `http://localhost:3000` lokalno, prod domen na Vercelu |
| `GOOGLE_TOKEN_ENC_KEY` | ključ kojim se šifruje Gmail refresh token u bazi | `openssl rand -base64 32`                              |
| `CRON_SECRET`          | tajna kojom se štiti `/api/emails/process`        | `openssl rand -hex 32`                                 |

`GOOGLE_TOKEN_ENC_KEY` mora biti isti u svim okruženjima koja dele bazu —
promena ključa čini postojeće tokene nečitljivim i svi moraju ponovo da povežu
nalog.

## 4. Kako se koristi

- **Admin** na `/admin/mejlovi` pravi šablone, otprema priloge (do 10 MB po
  fajlu) i dodaje CC/BCC adrese. U naslovu i telu šablona mogu da stoje
  podaci kontakta — `{{ime}}`, `{{prezime}}`, `{{firma}}`, `{{pozicija}}`,
  `{{grad}}` — i podaci pošiljaoca: `{{moje_ime}}`, `{{moje_prezime}}`,
  `{{moje_ime_i_prezime}}`, `{{moj_email}}`.
- **Mejlove šalju admin, urednik i korisnik.** Urednik pritom radi sa svim
  kontaktima (ne može mu se dodeliti kontakt, jer dodela ide samo na ulogu
  korisnika), a korisnik samo sa onima koji su mu dodeljeni na tom projektu.
- **Svaki od njih** na `/mejlovi` jednom klikne _Poveži Gmail_. Povezuje se
  isključivo nalog sa kojim je prijavljen u aplikaciju — drugi Google nalog
  aplikacija odbija. Tu se podešava i **potpis**, koji se pri otvaranju
  kompozera automatski dodaje na kraj poruke (kao potpis u Gmailu) i može se
  izmeniti za pojedinačni mejl.
- Mejl odlazi kao „Ime Prezime &lt;adresa&gt;" — ime se uzima sa Google naloga
  korisnika (`users.full_name`).
- Telo mejla, šabloni i potpis se pišu u editoru sa formatiranjem (podebljano,
  kurziv, podvučeno, veličina fonta, liste, linkovi, slike). Slika se nalepi
  (Ctrl+V) ili ubaci dugmetom; najviše 1 MB po slici, jer telo poruke putuje
  kroz server akciju koju Vercel ograničava na 4.5 MB.
- Potpis se kopira iz **Gmail podešavanja** (Settings → Signature). Slike iz
  potpisa kopiranog iz _mejla_ zaključane su za Gmail prijavu, pa na njihovom
  mestu ostaje žuto polje — klik na njega bira sliku sa računara.
- Poruka se šalje kao `multipart/alternative` (HTML + čist tekst za klijente
  bez HTML-a); slike iz teksta postaju `cid:` delovi poruke, jer mejl klijenti
  blokiraju `data:` slike. Stariji šabloni pisani kao čist tekst i dalje rade —
  prelomi redova se pretvaraju u `<br>` pri otvaranju.
- Kompozer se otvara sa **Kontaktiraj** na strani kontakta, u _Mojim
  kontaktima_ (red i mobilna kartica) i iz menija u admin tabeli kontakata.
- Poslati i zakazani mejlovi se vide na `/mejlovi`; zakazani se mogu otkazati
  dok ih cron ne preuzme.

Po uspešnom slanju upisuje se interakcija tipa _Email_, a status kontakta se
pomera za jedan stepenik naviše — nikad unazad:

| status pre slanja                  | status posle slanja |
| ---------------------------------- | ------------------- |
| prazno / „Nije kontaktiran”        | „Poslato”           |
| „Poslato” / „Poslati follow up”    | „Poslat follow up”  |
| „Dobijen odgovor”, „Prihvaćeno”, … | ne menja se         |

## 5. Follow up

Kad prođe zadati broj **radnih dana** od poslednjeg kontaktiranja, a odgovor
nije evidentiran, kontakt izlazi korisniku na `/mejlovi` u sekciji **Za follow
up** i dobija status „Poslati follow up”. Status upisuje isti cron koji šalje
zakazane mejlove (`/api/emails/process`) — nema drugog cron posla.

Kontaktiranje je i mejl poslat iz aplikacije i ručno evidentiranje preko
**Evidentiraj**; meri se ono što je novije. Ručni unosi se računaju tek od
`MANUAL_ANCHOR_SINCE` u `lib/follow-up.ts` (datum uvođenja podsetnika) —
istorija starija od toga se namerno ne budi, inače bi svima odjednom iskočile
desetine kontakata kontaktiranih pre nego što je tok postojao.

Radni dani su **ponedeljak–četvrtak**; petak, subota i nedelja se ne broje jer
se tada ne šalju mejlovi. Računa se po beogradskom vremenu, ne po UTC-u.
Spisak dana je konstanta u `lib/follow-up.ts`; broj dana i uključenost
podsetnika admin podešava na `/admin/mejlovi`.

Sledeći koraci:

- **Pošalji follow up** otvara kompozer; po slanju status sam prelazi u „Poslat
  follow up” i kontakt nestaje iz sekcije.
- Ako ni tada nema odgovora, posle zadatog broja radnih dana kontakt izlazi u
  sekciji **Za poziv**. Nestaje čim se evidentira interakcija tipa _Poziv_.
- **Dobijen odgovor** u obe sekcije postavlja taj status i sklanja kontakt.

Odgovor se prepoznaje i **automatski**: cron za kampanje
(`/api/campaigns/process`, vidi `docs/kampanje.md`) na svakih sat vremena
proverava Gmail niti mejlova poslatih iz aplikacije u poslednjih 30 dana.
Koristi samo dozvolu `gmail.metadata` (zaglavlja, ne i sadržaj tuđih poruka).
Kad nađe odgovor, kontakt dobija status „Dobijen odgovor”, a poruka se vidi u
**Inbox-u**. Ručno dugme ostaje za odgovore koji stignu drugim putem
(telefon, LinkedIn, drugi mejl).

## 6. Provera i rešavanje problema

Ručno pokretanje obrade zakazanih mejlova (bez čekanja cron-a):

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" \
  http://localhost:3000/api/emails/process
# → {"sent":1,"failed":0,"skipped":0,"swept":0,"promoted":0}
# promoted = kontakti kojima je upisan status "Poslati follow up"
```

U Supabase-u:

```sql
select jobname, schedule, active from cron.job;                     -- posao postoji?
select id, status_code, content, created                            -- 200 = ok, 401 = pogrešna tajna
  from net._http_response order by id desc limit 5;
select id, status, error, scheduled_at from public.emails           -- stanje outbox-a
  order by id desc limit 20;
```

Česti slučajevi:

- **„Gmail veza je istekla”** — korisnik je opozvao pristup ili je aplikacija
  ostala u _Testing_ modu. Veza se označi kao neispravna, a korisnik na
  `/mejlovi` dobija poziv da poveže nalog ponovo.
- **Mejl u statusu „Neuspešan”** — razlog piše uz sam mejl, a kontakt dobija
  status „Neuspelo”. Kad Gmail ne radi ili ima previše zahteva, mejl ostaje u
  redu i šalje se ponovo sam (posle 2 minuta do 2 sata, odnosno 15 minuta do 12
  sati). „Neuspešan” postaje tek kad svi pokušaji propadnu. Ako se ne zna da li
  je mejl otišao, ne ponavlja se, da ne bi stigao dva puta.
- **Mejl u statusu „Otkazan” sa razlogom** — pošiljaocu je u međuvremenu
  ukinut pristup ili je kontakt u korpi. Proverava se u trenutku slanja.
- **Adresa je blokirana** — uz status kontakta stoji oznaka, a kompozer traži
  da se potvrdi „Pošalji svejedno”.
- **Zakazani mejl kasni** — cron radi u minutnom ritmu, pa je odstupanje do
  ~1 minut normalno.
