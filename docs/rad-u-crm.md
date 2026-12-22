# Firme, zadaci, obaveštenja, korpa i istorija

## Pokretanje (pre deploya nove verzije)

U Supabase SQL editoru, **ovim redom i svaku posebno**:

1. `db/2026-12-1-status.sql` — dodaje status „Neuspelo”. Mora da se pokrene
   sama: Postgres ne dozvoljava da se nova vrednost enuma upotrebi u istoj
   transakciji u kojoj je dodata.
2. `db/2026-12-2-unapredjenja.sql` — firme, partnerstva, zadaci, obaveštenja,
   korpa, istorija izmena i funkcije za spajanje.

Obe samo dodaju, pa stara verzija aplikacije radi i dok nova ne izađe. Mogu da
se pokrenu više puta. Na kraju druge skripte je upit koji pokazuje da li je na
svim tabelama uključen RLS.

Novi cron posao **nije potreban**: dnevni pregled šalje isti posao koji šalje
zakazane mejlove.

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

- stigao je odgovor;
- mejl nije poslat ili nije isporučen;
- nalog za slanje je prekinut ili je dugo na pauzi;
- automatski poslovi ne rade (nisu se javili duže od 10 minuta) — to vidi
  administrator, uz uputstvo šta da proveri.

## Korpa i istorija izmena

Obrisan kontakt ide u **Korpu** (`/admin/korpa`): nestaje iz lista, pretrage i
kampanja, a zakazani mejlovi se otkazuju. Vraćanje vraća kontakt i istoriju,
ali ne i otkazane mejlove. Ništa se ne briše samo od sebe.

**Istorija izmena** (`/admin/istorija`, i na strani kontakta) beleži ko je i
kada promenio status, podatke, dodele, firme, uloge i kampanje. Prelazak u
„Poslati follow up” se ne beleži, jer ga aplikacija radi sama po isteku roka.
