# Email kampanje (hladni mejlovi sa follow up-ovima)

Modul **Kampanje** šalje automatizovane nizove mejlova sa više naloga
(Gmail i bilo koji SMTP), sam prepoznaje odgovore i zaustavlja follow up-ove
čim neko odgovori. Odgovori sa svih naloga stižu u jedan **Inbox**.

Pristup:

| Uloga    | Kampanje i leadovi | Email nalozi | Inbox                                   |
| -------- | ------------------ | ------------ | --------------------------------------- |
| admin    | da                 | da           | svi odgovori na projektu                |
| urednik  | da                 | samo pregled | svi odgovori na projektu                |
| korisnik | ne                 | ne           | samo odgovori na mejlove koje je poslao |

## 1. Podešavanje (jednom)

Redosled je bitan.

1. **Baza** — u Supabase SQL editoru pokreni `db/campaigns.sql`, **pre
   deploy-a nove verzije**. Stranica `/mejlovi` već filtrira po novim
   kolonama, pa bez ove skripte puca. Skripta je idempotentna: posle svake
   nove verzije aplikacije bezbedno je pokrenuti je ponovo (dodaje samo ono
   što fali — npr. pol i vokativ na kontaktima, razmak „od–do”). Termin
   slanja po leadu traži i `db/2027-01-1-oznake-i-termini.sql`, takođe **pre
   deploy-a**: bez njega nova verzija ne šalje kampanje.
2. **Deploy** aplikacije (Vercel).
3. **Cron** — u `db/campaigns-cron.sql` zameni `YOUR_APP_URL` i
   `YOUR_CRON_SECRET` (ista vrednost kao env var `CRON_SECRET`), pa je pokreni
   u SQL editoru. Poziva `/api/campaigns/process` svakog minuta: šalje dospele
   mejlove i čita nove odgovore. Postojeći cron za `/api/emails/process`
   ostaje kakav jeste.
4. **Env var (opciono)** — `TRACKING_SECRET` (`openssl rand -hex 32`) potpisuje
   linkove za praćenje klikova. Ako ga nema, koristi se `GOOGLE_TOKEN_ENC_KEY`.
   `APP_URL` mora biti javni domen aplikacije — od njega se prave linkovi za
   odjavu i praćenje.
5. **Google Cloud (samo za Gmail naloge u kampanjama)** — na _OAuth consent
   screen_ dodaj scope `https://www.googleapis.com/auth/gmail.readonly`.
   Google ga vodi kao _restricted_; za neverifikovanu internu aplikaciju to
   znači isti ekran „Google hasn't verified this app” kao i do sada i limit
   od 100 korisnika. Redirect URI je isti (`/api/google/callback`) — ništa
   novo se ne dodaje.

## 2. Email nalozi (`Kampanje → Email nalozi`)

Admin povezuje naloge sa kojih kampanje šalju. Svaki nalog ima svoj dnevni
limit, razmak između mejlova, potpis i postepeno zagrevanje.

**Gmail / Google Workspace** — dugme _Poveži Gmail_. Može bilo koji Google
nalog, ne mora biti onaj kojim si prijavljen. Slanje i čitanje idu preko
Gmail API-ja, pa nema lozinki.

**SMTP / IMAP** — dugme _Dodaj SMTP nalog_, sa gotovim podešavanjima za:

| Provajder                          | Napomena                                                                                                                     |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Gmail (app lozinka)                | Uključi 2FA, pa napravi _App password_ na myaccount.google.com → Security. Obična lozinka ne radi.                           |
| Outlook / Microsoft 365            | Admin domena mora da uključi _Authenticated SMTP_ za nalog (Microsoft ga podrazumevano gasi). OAuth za Outlook nije podržan. |
| Zoho                               | Koristi app lozinku ako je uključena 2FA.                                                                                    |
| Yahoo                              | Obavezna app lozinka.                                                                                                        |
| Ostalo (cPanel, hosting, Mailgun…) | Upiši host i port koje daje hosting. Port 465 = SSL, 587 = STARTTLS.                                                         |

Pre čuvanja aplikacija se prijavljuje na SMTP (i IMAP, ako je unet) i javlja
tačnu grešku ako nešto ne valja. Lozinke se čuvaju šifrovano
(`GOOGLE_TOKEN_ENC_KEY`).

**IMAP nije obavezan**, ali bez njega aplikacija ne vidi odgovore sa tog
naloga — follow up-ovi bi išli i onima koji su već odgovorili. Takav nalog
ima oznaku „Ne čita odgovore”.

**Limiti** — preporuka za hladne mejlove je 30–50 mejlova dnevno po nalogu.
Kapacitet se povećava brojem naloga, ne limitom.

**Razmak između mejlova (od–do)** — npr. „od 3 do 8 minuta”: posle svakog
mejla nalog čeka nasumično vreme u tom opsegu, pa slanje ne ide u pravilnim
razmacima kao kod mašine. Forma odmah pokazuje koliko je to najviše mejlova
na sat.

**Kopija u „Poslato”** — SMTP nalozi sa IMAP-om posle svakog mejla stavljaju
kopiju u folder za poslato, pa je nit potpuna i u tvom webmail-u / Outlook-u.
Gmail i Microsoft 365 to rade sami.
**Postepeno zagrevanje** kreće od 5 mejlova prvog dana i dodaje 3 svakog
sledećeg dok ne stigne do limita.

Ako nalog prestane da radi (promenjena lozinka, opozvan pristup), dobija
status „Veza prekinuta”, kampanje ga preskaču, a na stranici naloga stoji
razlog. Rešava se ponovnim povezivanjem.

**Lista blokiranih** (na dnu iste stranice) — adrese ili celi domeni kojima se
nikad ne šalje. Ovde automatski završavaju odjavljeni i neisporučive adrese.

## 3. Kampanja

`Kampanje → Nova kampanja`. Kampanja pripada aktivnom projektu.

### Niz mejlova

- Do 10 koraka. Za svaki korak se bira posle koliko dana od prethodnog ide
  (follow up „posle X dana ako nema odgovora”).
- **Ista nit** — follow up ide kao odgovor na prethodni mejl (isti naslov sa
  „Re:”), kod primaoca u istoj konverzaciji. Isključi za mejl sa novim
  naslovom.
- **A/B varijante** — do 5 varijanti po koraku; leadovi se ravnomerno dele, a
  Pregled pokazuje rezultate po varijanti.
- **Personalizacija** — otkucaj `{{` u naslovu ili tekstu i izaberi polje iz
  liste (ili dugme „Ubaci polje”): `{{ime}}`, `{{prezime}}`, `{{firma}}`,
  `{{pozicija}}`, `{{grad}}`, `{{moje_ime}}`… kao u kompozeru, plus sve
  dodatne kolone iz CSV importa (npr. `{{web_sajt}}`).
  - **Oslovljavanje po padežu**: `{{oslovljavanje}}` → „Poštovani Predraže”,
    „Poštovana Ljubice”. Delovi posebno: `{{poštovani}}` (Poštovani/Poštovana),
    `{{dragi}}` (Dragi/Draga), `{{ime_vokativ}}` (Predraže, Ljubice, Milošu,
    Petre, Majo; Nikola, Luka, Marko ostaju isti).
  - Pol se pogađa po imenu (ime na -a je žensko, osim izuzetaka kao Nikola,
    Luka, Nemanja, Ilija…). Ako je pogrešno — za strana imena ili Sašu koja je
    žensko — ispravlja se jednim klikom u koloni „Oslovljavanje” na listi
    leadova ili u formi kontakta (polja „Pol” i „Ime u vokativu”). Ispravka
    važi za taj kontakt svuda. U CSV-u mogu da postoje kolone `pol` (m/ž) i
    `vokativ`.
  - Rezervna vrednost kad polje je prazno: `{{ime_vokativ | kolega}}`.
  - Spintax, da svaki mejl ne bude identičan: `{Zdravo|Pozdrav|Dobar dan}`.
- **Pregled** prikazuje mejl popunjen podacima pravog leada, a **Probni mejl**
  ga šalje na tvoju adresu sa izabranog naloga.

Kampanja ne kreće ako neki placeholder ne postoji ni kao polje ni kao CSV
kolona — da ne ode mejl sa „{{imee}}” u tekstu.

**Mejl šabloni.** Šabloni sa strane **Podešavanja → Mejl šabloni** rade i u
kampanji. Dugme **Šabloni** u svakom koraku ubacuje šablon, a admin tu može i da
sačuva korak kao šablon (nov ili preko postojećeg). Obrnuto, na strani Mejl
šabloni megafon pored šablona otvara izabranu kampanju sa tim šablonom, a **Uzmi
iz kampanje** pravi šablon od mejla iz kampanje. Tekst se kopira: kasnija izmena
šablona ne menja kampanje u kojima je već upotrebljen. Rezervne vrednosti,
nasumične varijacije i polja iz CSV-a rade samo u kampanjama, pa prozor za
šablon upozori ako ih u tekstu ima.

### Leadovi

- **Dodaj iz kontakata** — filter po kategoriji, statusu u projektu i
  pretrazi. Podrazumevano preskače kontakte koji su već u drugoj kampanji.
- **Uvezi CSV** — prepoznaje zarez, tačku-zarez (Excel) i tab. Kolone se
  povezuju sa poljima (Email, Ime, Firma…), a ostale postaju polja za
  personalizaciju. Postojeći kontakti se nalaze po mejlu, novi se prave u
  CRM-u. Do 5000 redova po uvozu.
  - Jedna kolona sa punim imenom („Ime i prezime”, „Full Name”, ili „Ime” u
    kojoj stoje oba) deli se na ime i prezime: prva reč je ime, ostatak
    prezime, a titula ispred imena (dr, prof.) se izostavlja. Podela se vidi
    ispod naziva kolone pre uvoza. Ako je u fajlu prvo prezime, izaberi
    „Prezime i ime”. Isto važi za uvoz u **Kontaktima**.
- Iz tabele **Kontakti** izabrane kontakte šalje u kampanju dugme **Dodaj u
  kampanju**.
- Masovne akcije u tabeli leadova: zakaži slanje, pauziraj, nastavi, kreni
  ispočetka, ukloni.

**Termin slanja.** Jednom leadu (klik na „Sledeće slanje”) ili više njih
(izbor pa **Zakaži slanje**) može da se odredi datum ili raspon datuma. Termin
ima prednost nad rasporedom kampanje:

- važi samo za **sledeći** mejl, bilo da je prvi ili follow up; ostali koraci
  idu po nizu, računajući od dana kada je taj mejl otišao;
- **jedan datum** se poštuje i kad kampanja tog dana inače ne šalje;
- **raspon** koristi samo dane slanja kampanje, osim ako se uključi „Šalji i
  danima kada kampanja inače ne šalje”. Više leadova se ravnomerno deli na dane;
- sati slanja kampanje važe uvek;
- tog dana ti leadovi idu prvi i ne zaustavlja ih limit novih leadova. Dnevni
  limit kampanje i naloga važi i za njih;
- ako mejl ne ode do kraja termina (limit, pauza kampanje), lead se vraća na
  raspored kampanje;
- pauziran, zaustavljen ili lead sa greškom se zakazivanjem ponovo uključuje.
  Preskaču se oni koji su odgovorili, odjavili se ili su prošli ceo niz.

„Nastavi” čuva termin koji još važi, a „Kreni ispočetka” ga briše. Datum
izabran u Inbox-u (sledeći follow up) zamenjuje termin.

Adrese sa liste blokiranih se ne dodaju. Isti mejl se u istoj kampanji
pojavljuje samo jednom.

### Podešavanja

- **Nalozi (rotacija)** — novi leadovi se raspoređuju na nalog sa najviše
  slobodnog kapaciteta tog dana. Follow up uvek ide sa istog naloga kao prvi
  mejl, inače ne bi bio u istoj niti.
- **Raspored** — dani i vreme slanja, u vremenskoj zoni kampanje (za strane
  tržišne kampanje izaberi njihovu zonu).
- **Limiti** — dnevni maksimum kampanje i, opciono, novih leadova dnevno.
  Follow up-ovi imaju prednost nad novim leadovima. Pored toga važi limit
  svakog naloga.
- **Zaustavi na odgovor** (preporučeno) i **zaustavi i na automatski
  odgovor**.
- **Šalji kao čist tekst** — mejl izgleda kao otkucan u Gmail-u: bez
  formatiranja, slika i praćenja. Najbolja isporučivost za lične mejlove.
- **Link za odjavu** — podrazumevano **isključen**. Treba samo za masovne
  mejlove i newslettere (vidi odeljak 6).
- **Praćenje otvaranja** i **klikova** — podrazumevano isključeno.

### Provera pre pokretanja

„Pokreni kampanju” prvo otvori proveru. Zaustavljaju je greške (nema naloga,
teksta ili leadova). Upozorava na prazna polja bez rezervne vrednosti,
duplikate, blokirane adrese i na domen bez SPF, DKIM ili DMARC zapisa. Sa
upozorenjima kampanja može da krene.

## 4. Kako slanje radi

Cron se budi svakog minuta. Za svaku aktivnu kampanju čiji je prozor za
slanje otvoren (ili je lead zakazan baš za taj dan):

1. Uzima leadove kojima je došao red: prvo one sa terminom za danas, pa follow
   up-ove, pa nove.
2. Preskače lead čiji kontakt u CRM-u ima zatvoren status (Dobijen odgovor,
   Na čekanju, Prihvaćeno, Odbijeno) i adrese sa liste blokiranih.
3. Bira nalog koji sme da šalje (dnevni limit, zagrevanje i nasumičan
   razmak „od–do” od prethodnog mejla) i šalje.
4. Po slanju zakazuje sledeći korak za X dana. Posle poslednjeg koraka lead je
   „Niz završen”.

Svaki poslat mejl se upisuje kao kontaktiranje u CRM-u (istorija kontakta,
analitika), a kontakt dobija status kao kod ručnog slanja.

Greške:

- adresa ne postoji (server odbije primaoca ili stigne bounce) → lead
  „Neisporučivo”, adresa ide na listu blokiranih;
- pogrešna lozinka ili opozvan pristup → nalog „Veza prekinuta”, njegovi
  leadovi čekaju;
- **previše zahteva** (limit provajdera) → nalog pravi pauzu od 15 minuta, pa
  duplo dužu svaki sledeći put, najviše 12 sati. Ako Gmail kaže do kada, čeka
  se bar do tada;
- **server ne radi** → pauza od 5 minuta, pa duplo duža, najviše 1 sat.

Pauza se vidi na kartici naloga. Dok traje, leadovi čekaju, pokušaji im se ne
troše, a kampanja nastavlja sama. Posle četvrte uzastopne pauze stiže
obaveštenje.

Dvostruko slanje istog koraka je onemogućeno i na nivou baze.

## 5. Prepoznavanje odgovora i Inbox

Cron na svakih 5 minuta čita sandučiće povezanih naloga (Gmail API ili
IMAP) i traži poruke koje su odgovor na mejl iz kampanje: po zaglavljima niti
(`In-Reply-To`/`References`), po Gmail niti i po adresi pošiljaoca. Ostala
pošta se ne čita dalje od zaglavlja i ne čuva se.

Kad stigne odgovor:

- niz za taj lead staje (status „Odgovorio”);
- kontakt u CRM-u dobija status „Dobijen odgovor” i belešku u istoriji;
- poruka se pojavljuje u **Inbox-u**.

Čitanje kreće od poslednjeg **uspešnog** čitanja. Ako Gmail satima ne radi,
odgovori koji su stigli u međuvremenu se pokupe kad proradi.

Obaveštenje da isporuka **kasni** ne menja ništa: server i dalje pokušava.
Lead postaje „Neisporučivo”, a kontakt „Neuspelo”, tek kad stigne konačno
odbijanje. Na listu blokiranih ide samo adresa koja ne postoji.

Automatski odgovori („van kancelarije”) se prepoznaju posebno i po
podrazumevanom podešavanju ne prekidaju niz. Bounce poruke označavaju lead
kao neisporučiv.

Isto važi i za mejlove poslate ručno iz kompozera: aplikacija na svakih sat
vremena proverava Gmail niti poslatih mejlova (dozvola `gmail.metadata`, koju
lični Gmail već ima) i javlja odgovore u Inbox i u CRM.

**Inbox** (`/inbox`):

- filteri: nepročitano, odgovori, automatski, neisporučeno, po oznaci i po
  kampanji;
- cela prepiska sa osobom na jednom mestu;
- **odgovor iz aplikacije** — ide sa istog naloga, u istu nit (i preko SMTP-a:
  zaglavlja `In-Reply-To`/`References` i naslov „Re: …”);
- **prečice**: `j`/`k` sledeća/prethodna poruka, `r` odgovori, `u` označi kao
  nepročitano, `Esc` nazad na listu;
- **oznake**: Zainteresovan, Sastanak zakazan, Javiti se kasnije, Nije
  zainteresovan, Pogrešna osoba, Van kancelarije. „Zainteresovan” postavlja
  oznaku interesa na kontakt, a „Nije zainteresovan” status „Odbijeno”.

## 6. Odjava i isporučivost

- **Odjava je podrazumevano isključena.** Pojedinačan poslovni mejl („mejl
  sa tekstom, samo automatizovan”) je tehnički ne zahteva: Gmail i Yahoo traže
  link za odjavu od pošiljalaca koji im šalju 5.000+ mejlova dnevno. Za
  nepoznate primaoce je ipak dobra praksa (i očekivanje propisa o zaštiti
  podataka) da postoji način da kažu „ne” — dovoljna je rečenica u tekstu,
  npr. „Ako vam ovo nije zanimljivo, samo mi odgovorite i neću vam se više
  javljati”. Odgovor zaustavlja niz automatski. Kad se odjava uključi u podešavanjima
  kampanje, mejl dobija zaglavlje `List-Unsubscribe` (odjava jednim klikom) i
  rečenicu na dnu; odjavljena adresa ide na listu blokiranih u svim
  kampanjama. `{{odjava}}` u tekstu ubacuje link na željeno mesto.
- Praćenje otvaranja je podrazumevano isključeno. Nevidljiva slika i
  preusmereni linkovi mogu da pošalju mejl u spam, a Apple Mail i Gmail
  otvaraju slike sami, pa su brojke otvaranja približne. Odgovori su pouzdana
  mera.
- Za domene sa kojih se šalje podesi **SPF, DKIM i DMARC** kod provajdera
  domena. Bez toga deo mejlova završava u spamu bez obzira na aplikaciju.

## 7. Šta ne postoji (u odnosu na Instantly)

- **Mreža za zagrevanje** (warmup pool, gde nalozi međusobno razmenjuju i
  „spasavaju” mejlove iz spama) — to je zasebna infrastruktura sa hiljadama
  naloga. Ovde postoji samo postepeno povećanje broja mejlova; za pravi
  warmup može se koristiti spoljni servis paralelno.
- **Baza leadova** i obogaćivanje podataka — leadovi dolaze iz CRM-a ili CSV-a.
- **Outlook OAuth** — Microsoft nalozi se povezuju preko SMTP/IMAP.
- **AI razvrstavanje odgovora** — oznake se postavljaju ručno (automatski se
  prepoznaju samo bounce i „van kancelarije”).

## 8. Pretraga i prečice u celoj aplikaciji

- **Brza pretraga**: `Ctrl+K` (na Mac-u `⌘K`) bilo gde — kontakti po imenu i
  prezimenu, firmi, mejlu ili telefonu, kampanje i stranice. Strelice biraju,
  Enter otvara.
- **Pretraga kontakata** traži svaku reč u bilo kom polju i bez obzira na
  kvačice i redosled: „marko petrovic”, „petrović marko”, „djordje”,
  „marko@acme.rs”, „0641112222” (nalazi i „+381 64 111 2222”). Taster `/`
  prebacuje u polje za pretragu, `Esc` ga briše. Napredna sintaksa
  (`?ime=marko,grad=beograd`) radi kao i ranije.
- **Moji kontakti** imaju istu pretragu.

## 9. Provera i problemi

```sql
-- da li cron radi
select jobname, schedule, active from cron.job;
select id, status_code, content, created
  from net._http_response order by id desc limit 5;
```

`content` poslednjih odgovora pokazuje koliko je mejlova poslato i koliko
odgovora pročitano u tom krugu.

| Simptom                                               | Uzrok i rešenje                                                                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Kampanja je aktivna, a ništa ne ide                   | Van prozora za slanje (vidi „Sledeći prozor” ispod naziva), nalozi su na dnevnom limitu ili nijedan nalog nije izabran. |
| Nalog ima „Veza prekinuta”                            | Promenjena lozinka / opozvan pristup. Poveži ponovo (Gmail) ili izmeni lozinku (SMTP).                                  |
| Odgovori se ne pojavljuju                             | Nalog nema IMAP ili Gmail nalog nema dozvolu za čitanje (poveži ponovo). Greška čitanja stoji na kartici naloga.        |
| Outlook javlja „SmtpClientAuthentication is disabled” | U Microsoft 365 admin centru uključi _Authenticated SMTP_ za taj nalog.                                                 |
| `/mejlovi` javlja grešku posle deploy-a               | Nije pokrenut `db/campaigns.sql`.                                                                                       |
