# Aplikacija za iPhone

Aplikacija je u `ios/`. Traži **iOS 26 ili noviji** (zbog Liquid Glass izgleda) i
**Xcode 26 ili noviji** na Mac-u.

Sve strane i sve radnje sa sajta su izvorni iOS ekrani. Aplikacija sa servera
uzima samo podatke, pa izmene podataka vidi odmah. Nova strana ili dugme na
sajtu mora da se doda i u `ios/`, i tada se aplikacija ponovo instalira.

Web prikaz postoji na samo dva mesta, kao i u Apple Mail-u: za sadržaj mejla i
za polje u kome se mejl piše. Oba rade na telefonu, bez učitavanja sajta.

## Podešavanje (jednom)

### 1. Baza

Pokreni `db/2027-01-2-iphone.sql` u Supabase SQL editoru.

### 2. Ključ za obaveštenja

1. Na [developer.apple.com/account](https://developer.apple.com/account) otvori
   **Certificates, Identifiers & Profiles → Keys → +**.
2. Upiši ime (npr. `CR HUB push`), štikliraj **Apple Push Notifications service
   (APNs)**. Pod **Configure** izaberi okruženje **Sandbox & Production**.
3. Preuzmi `.p8` fajl. Može da se preuzme **samo jednom**, pa ga sačuvaj. Ne
   stavljaj ga u repozitorijum, jer je javan.
4. Na Vercelu (Settings → Environment Variables) dodaj:

   | Promenljiva        | Vrednost                                         |
   | ------------------ | ------------------------------------------------ |
   | `APNS_TEAM_ID`     | Team ID, piše na strani **Membership details**   |
   | `APNS_KEY_ID`      | Key ID, piše pored ključa                        |
   | `APNS_PRIVATE_KEY` | ceo sadržaj `.p8` fajla, sa redovima `BEGIN/END` |
   | `APNS_BUNDLE_ID`   | `com.ostojal.crhub`                              |

5. Ponovo objavi sajt.

### 3. Instalacija na telefon

1. Otvori `ios/CRHub.xcodeproj` u Xcode-u.
2. Klikni na projekat **CRHub** → **Signing & Capabilities** → izaberi svoj
   **Team**. Ako Xcode javi da je Bundle Identifier zauzet, promeni ga i istu
   vrednost upiši u `APNS_BUNDLE_ID`.
3. Ako sajt nije na `https://cr.fondigital.org`, upiši svoju adresu u
   `ios/Config/Info.plist` (`CRHubURL`). Mora da bude ista kao `APP_URL`.
4. Poveži telefon kablom, izaberi ga gore u Xcode-u i pritisni **Run** (⌘R).
   Prvi put telefon traži da uključiš Settings → Privacy & Security →
   **Developer Mode**.

Ovako instalirana aplikacija radi **godinu dana**, posle se samo ponovo pritisne
Run. Kabl više nije potreban i Xcode može da se zatvori.

### 4. Prvo otvaranje

Prijavi se Google nalogom i dozvoli obaveštenja. Zvonce → **Pošalji probno
obaveštenje** pokazuje da li sve radi; ako ne radi, tu piše i zašto.

Ako si na istom telefonu imao CR HUB dodat iz Safarija, obriši tu ikonicu, inače
svako obaveštenje stiže dvaput.

## Donja traka

Podrazumevano su na njoj Kontakti, Kampanje, Inbox i Zadaci. Menja se u
**Meni → Donja traka**: do četiri strane, bilo kojim redom. Ono što nije na
traci stoji u Meniju. Izbor se pamti na telefonu.

## Obaveštenja

Stižu za svaki odgovor na mejl, i kad je aplikacija zatvorena. Dugim pritiskom
na obaveštenje dobijaš **Odgovori** (tekst se šalje odmah, u istu prepisku) i
**Označi kao pročitano**. Oba traže otključan telefon. Ako odgovor ne može da se
pošalje, stiže obaveštenje sa razlogom i tvojim tekstom.

Broj na ikonici su nepročitane poruke na svim projektima.

Koliko brzo stižu zavisi od toga koliko se često proverava pošta: kampanje na 5
minuta, a ručno poslati mejlovi na 5 minuta prvih 7 dana, pa na sat.

### Greške pri probnom slanju

| Piše                       | Šta da uradiš                                                |
| -------------------------- | ------------------------------------------------------------ |
| `InvalidProviderToken`     | `APNS_KEY_ID`, `APNS_TEAM_ID` ili ključ nisu iz istog naloga |
| `BadEnvironmentKeyInToken` | ključ nije napravljen za **Sandbox & Production**            |
| `DeviceTokenNotForTopic`   | `APNS_BUNDLE_ID` nije isti kao Bundle Identifier u Xcode-u   |

## Za razvoj

Server i aplikacija se menjaju zajedno:

| Šta                          | Server                                    | Aplikacija                      |
| ---------------------------- | ----------------------------------------- | ------------------------------- |
| podaci za ekran              | `/api/ios/screen/…`, `lib/ios/screens.ts` | `Core/Models.swift`, `Screens/` |
| radnje (server akcije)       | `/api/ios/action`, `lib/ios/actions.ts`   | `API.call`, `AppModel.run`      |
| prijava i povezivanje Gmaila | `/api/ios/login`, `/api/ios/google`       | `Core/Session.swift`            |

Strane sajta i ekrani aplikacije čitaju podatke istim funkcijama iz
`lib/screens/`, a server akcije same proveravaju prava. Nova server akcija mora
da se doda na spisak u `lib/ios/actions.ts` da bi aplikacija smela da je pozove.

Aplikacija iz Xcode-a može da se pokrene sa lokalnim serverom: u šemi se upiše
promenljiva `CRHUB_URL` (npr. `http://localhost:3000`). Radi samo u Debug verziji.

Svako guranje izmene u `ios/` proverava da li se aplikacija prevodi
(`.github/workflows/ios.yml`).
