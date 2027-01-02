# Firme, zadaci, obaveštenja, korpa i istorija

## Pokretanje (pre deploya nove verzije)

U Supabase SQL editoru, **ovim redom i svaku posebno**:

1. `db/2026-12-1-status.sql` — dodaje status „Neuspelo”. Mora da se pokrene
   sama: Postgres ne dozvoljava da se nova vrednost enuma upotrebi u istoj
   transakciji u kojoj je dodata.
2. `db/2026-12-2-unapredjenja.sql` — firme, partnerstva, zadaci, obaveštenja,
   korpa, istorija izmena i funkcije za spajanje.

3. `db/2027-01-1-oznake-i-termini.sql` — spisak oznaka interesovanja i termin
   slanja po leadu (`docs/kampanje.md`). Postojeće oznake na kontaktima ostaju.

Stara verzija aplikacije radi i dok nova ne izađe. Skripte mogu da se pokrenu
više puta. Na kraju druge je upit koji pokazuje da li je na svim tabelama
uključen RLS.

Novi cron posao **nije potreban**: dnevni pregled šalje isti posao koji šalje
zakazane mejlove.

## Izbor više kontakata

Kvadratić bira jedan red. **Cmd** (na Windows-u Ctrl) **+ klik** bilo gde na red
dodaje ga ili skida, a **Shift + klik** bira sve od poslednjeg kliknutog reda.
Radi u Kontaktima, Mojim kontaktima, leadovima kampanje i Korpi. Izbor u
Kontaktima ostaje i kad se promeni strana.

Traka iznad tabele menja sve izabrane odjednom: pristup, status, interesovanje,
kategoriju, kontaktiranje i kampanju.

## Kategorije

Kategorija stoji na samom kontaktu i važi na svim projektima. Administrator je
menja klikom u koloni **Kategorija**, a odatle može i da upiše novu (**Nova
kategorija…**). Urednik je samo vidi.

## Oznake interesovanja

Oznaka stoji na kontaktu po projektu i vidi se kao kolona **Interesovanje** u
Kontaktima. Klik na nju menja je na licu mesta; isto može i na strani kontakta,
kroz „Izmeni status” i uz evidentiranje.

Administrator novu oznaku može da upiše ručno (**Nova oznaka…**) i ona ostaje na
spisku za ostale kontakte. Naziv, boja, redosled i brisanje su u `Podešavanja →
Oznake interesovanja`. Brisanje oznake ne briše kontakte, samo ostaju bez nje.
Urednik dodeljuje postojeće oznake.

Odgovor označen kao „Zainteresovan” u Inbox-u i dalje kontaktu daje oznaku „Bili
zainteresovani”, dok god je ta oznaka na spisku.

## Firme (`/firme`)

- **Tabla** — faze partnerstva: Potencijalni, Kontaktirani, U pregovorima,
  Dogovoreno, Odbijeno. Svaka kartica nosi vrednost (RSD ili EUR), a iznad
  kolone stoji zbir. Tabla je posebna za svaki projekat.
- **Popuni iz statusa** — firme koje su već kontaktirane dodaje u fazu prema
  statusu njihovih kontakata. Firme koje su već na tabli ne dira.
- **Sve firme** — spisak sa brojem kontakata. Firma nastaje sama kad se upiše
  kod kontakta.
- **Duplikati** (samo administrator) — firme sa skoro istim nazivom („Delta
  d.o.o.” i „Delta doo”) i kontakti sa istim mejlom, ili sa istim imenom u
  istoj firmi. Spajanje firmi ne može da se vrati. Kod spajanja kontakata
  istorija, mejlovi, zadaci i kampanje prelaze na kontakt koji ostaje, a ostali
  idu u korpu.

Administrator i urednik uređuju tablu i podatke firme; preimenovanje i
spajanje radi samo administrator.

## Zadaci (`/zadaci`)

Zadatak ima rok, osobu i po želji kontakt. Prikazani su redom: kasni, danas,
narednih 7 dana, kasnije.

**Dnevni pregled mejlom** svako uključuje za sebe na istoj strani. Stiže posle
7 h: zadaci za danas i oni koji kasne, kontakti za follow up i poziv i
nepročitani odgovori. Ako nema ničega, mejl se ne šalje. Ide sa povezanog
Gmail-a korisnika njemu samom, a ko ga nije povezao dobija ga sa prvog
ispravnog naloga za kampanje.

## Obaveštenja (zvonce)

- stigao je odgovor, uključujući automatske („van kancelarije”);
- mejl nije poslat ili nije isporučen;
- nalog za slanje je prekinut ili je dugo na pauzi;
- automatski poslovi ne rade (nisu se javili duže od 10 minuta) — to vidi
  administrator, uz uputstvo šta da proveri.

### Na telefonu (push)

Svaki odgovor može da stigne i kao obaveštenje na telefon ili računar: i na
mejl iz kampanje i na ručno poslat mejl, uključujući automatske odgovore.
Neisporučeni mejlovi i ostalo stižu samo u zvonce. Dobijaju ga pošiljalac (kod
kampanje njen vlasnik) i ljudi kojima je kontakt dodeljen.

Podešavanje (jednom):

1. Pokreni `db/2026-12-3-push.sql` u Supabase SQL editoru.
2. Napravi ključeve sa `npx web-push generate-vapid-keys` i upiši ih na Vercelu
   kao `VAPID_PUBLIC_KEY` i `VAPID_PRIVATE_KEY`. `APP_URL` mora da bude pravi
   `https` domen, inače Apple odbija poruke.
3. Ponovo objavi aplikaciju.

Ako obaveštenje ne stiže: zvonce → **Pošalji probno na sve moje uređaje**. Za
svaki uređaj piše da li je poruka poslata ili koja je greška. „Poslato” znači
da ju je Apple ili Google primio; ako se tada ne vidi, problem je na uređaju.

Ako se ključevi kasnije promene, svako mora ponovo da uključi obaveštenja.

Na iPhone-u (iOS 16.4 ili noviji):

1. Otvori sajt u Safariju → **Podeli** → **Dodaj na početni ekran**.
2. Uđi preko te ikonice i prijavi se. U običnoj Safari kartici ne radi.
3. Zvonce → **Uključi obaveštenja na ovom uređaju** → dozvoli. Odmah stiže
   probno obaveštenje.

Umesto toga može da se instalira prava aplikacija, sa brojem na ikonici i
odgovaranjem iz obaveštenja: [iphone.md](iphone.md).

Odgovori na mejlove iz kampanja stižu do 5-6 minuta posle mejla. Isto važi i za
ručno poslate prvih 7 dana; stariji se proveravaju na sat vremena. Odjava iz aplikacije
isključuje obaveštenja na tom uređaju.

## Korpa i istorija izmena

Obrisan kontakt ide u **Korpu** (`/admin/korpa`): nestaje iz lista, pretrage i
kampanja, a zakazani mejlovi se otkazuju. Vraćanje vraća kontakt i istoriju,
ali ne i otkazane mejlove. Ništa se ne briše samo od sebe.

**Istorija izmena** (`/admin/istorija`, i na strani kontakta) beleži ko je i
kada promenio status, podatke, dodele, firme, uloge i kampanje. Prelazak u
„Poslati follow up” se ne beleži, jer ga aplikacija radi sama po isteku roka.
