# Aplikacija za iPhone

Aplikacija je u `ios/`. Traži **iOS 26 ili noviji** (zbog Liquid Glass izgleda) i
**Xcode 26 ili noviji** na Mac-u.

Trake, pretraga, obaveštenja i prijava su izvorni iOS ekrani, a sadržaj između
njih su iste strane kao na sajtu. Zato svaka izmena sajta stigne u aplikaciju
čim se objavi na Vercelu, bez nove instalacije. Aplikacija se ponovo instalira
samo kad se promeni nešto u `ios/`.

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
3. Ako sajt nije na `https://crhub-omega.vercel.app`, upiši svoju adresu u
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

Sajt aplikaciju prepoznaje po `CRHubiOS` u User-Agent-u (`lib/ios/app.ts`) i tada
ne crta zaglavlje i donju traku. Trake se pune preko
`components/ios/ios-bridge.tsx`, a na drugoj strani je
`ios/CRHub/WebViewController.swift`; ta dva fajla se menjaju zajedno.

Svako guranje izmene u `ios/` proverava da li se aplikacija prevodi
(`.github/workflows/ios.yml`).
