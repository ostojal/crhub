import SwiftUI

/// Isti tekst kao na javnoj strani /privatnost; menjaju se zajedno.
struct PrivacyView: View {
    private struct Part {
        let text: LocalizedStringKey
        var isItem = false
    }

    private static let sections: [(title: String, parts: [Part])] = [
        ("1. O aplikaciji", [
            Part(text: "CR HUB je interni CRM alat kojim jedan tim vodi poslovne kontakte, raspoređuje ih među članovima tima, evidentira kontaktiranja i šalje mejlove. Aplikacija nije javni servis: nalog se ne otvara samostalno, već ga administrator unapred odobrava."),
            Part(text: "Za sva pitanja o podacima piši na [info@fondigital.org](mailto:info@fondigital.org)."),
        ]),
        ("2. Koje podatke čuvamo", [
            Part(text: "**Podaci o korisnicima aplikacije:** ime, email adresa i profilna slika sa Google naloga kojim se korisnik prijavljuje, kao i uloga koju mu je dodelio administrator.", isItem: true),
            Part(text: "**Podaci o poslovnim kontaktima:** naziv firme, ime i prezime, pozicija, email, telefon, grad i beleške — podaci koje tim sam unosi radi poslovne saradnje.", isItem: true),
            Part(text: "**Evidencija rada:** zapisi o kontaktiranjima (tip, vreme, beleška), status saradnje sa kontaktom i podaci o dodeli kontakata članovima tima.", isItem: true),
            Part(text: "**Mejlovi poslati iz aplikacije:** primalac, CC/BCC, naslov, tekst, izabrani prilozi, vreme slanja i status slanja. U kampanjama u kojima je praćenje uključeno beleži se i da li je mejl otvoren i da li je kliknut link u njemu.", isItem: true),
            Part(text: "**Odgovori na te mejlove:** pošiljalac, naslov, tekst i vreme odgovora, automatskih odgovora i obaveštenja o neisporučenim mejlovima.", isItem: true),
            Part(text: "**Lista blokiranih adresa:** adrese koje su se odjavile ili na koje mejl nije mogao da bude isporučen, da im aplikacija više ne bi pisala.", isItem: true),
        ]),
        ("3. Podaci sa Google naloga", [
            Part(text: "Aplikacija koristi Google naloge na tri načina:"),
            Part(text: "**Prijava** — koriste se osnovni podaci profila (ime, email adresa, profilna slika) da bi se korisnik prepoznao i povezao sa ulogom koju mu je dao administrator.", isItem: true),
            Part(text: "**Lični Gmail nalog člana tima** — dozvola https://www.googleapis.com/auth/gmail.send služi za slanje mejlova koje korisnik sastavi i pošalje ili zakaže u aplikaciji, i dnevnog pregleda koji aplikacija šalje samom korisniku ako ga je uključio. Dozvola https://www.googleapis.com/auth/gmail.metadata služi da se pročitaju zaglavlja (pošiljalac, primalac, naslov, vreme) i kratak izvod poruka u nitima mejlova poslatih iz aplikacije, da bi se prepoznalo da je stigao odgovor i da bi nastavak prepiske otišao u istu nit. Sadržaj poruka ovom dozvolom nije dostupan.", isItem: true),
            Part(text: "**Nalozi za kampanje** — nalog koji administrator ili urednik posebno poveže za slanje kampanja traži https://www.googleapis.com/auth/gmail.send i https://www.googleapis.com/auth/gmail.readonly. Aplikacija u sandučetu tog naloga traži odgovore na mejlove iz kampanja, automatske odgovore i obaveštenja o neisporučenim mejlovima. Takve poruke (pošiljalac, naslov, tekst i vreme) čuva i prikazuje u Inbox-u aplikacije. Ostale poruke se ne čuvaju: za njih se proveravaju samo zaglavlja, da bi se utvrdilo da nisu odgovor.", isItem: true),
            Part(text: "CR HUB **ne menja** i **ne briše** poruke iz Gmail sandučeta, niti pristupa kontaktima, kalendaru ili fajlovima sa Google naloga."),
            Part(text: "Da bi zakazani mejl mogao da bude poslat i odgovor prepoznat i kada korisnik nije prijavljen, aplikacija čuva Google „refresh token” povezanog naloga. Token se u bazi čuva šifrovan (AES-256-GCM) i koristi se isključivo za opisane namene."),
            Part(text: "Povezivanje Gmail naloga je dobrovoljno i prekida se u svakom trenutku — u samoj aplikaciji (stranica „Mejlovi”, a za naloge za kampanje „Kampanje” → „Nalozi”) ili na [myaccount.google.com/permissions](https://myaccount.google.com/permissions). Prekidom veze aplikacija briše sačuvani token."),
        ]),
        ("4. Limited Use", [
            Part(text: "Korišćenje i prenos podataka dobijenih preko Google API-ja u aplikaciji CR HUB u skladu je sa [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), uključujući i zahteve iz odeljka Limited Use."),
            Part(text: "CR HUB's use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy, including the Limited Use requirements."),
        ]),
        ("5. Gde se podaci čuvaju i sa kim se dele", [
            Part(text: "Podaci se čuvaju u bazi kod pružaoca usluge Supabase, a aplikacija je hostovana na Vercelu. Ti pružaoci obrađuju podatke isključivo u ulozi tehničke infrastrukture. Mejlovi se šalju preko Gmail API-ja ili preko mejl servera (SMTP/IMAP) koji administrator sam podesi."),
            Part(text: "Podatke ne prodajemo, ne ustupamo trećim licima za reklamiranje i ne koristimo za treniranje modela veštačke inteligencije. Pristup podacima unutar aplikacije imaju samo članovi tima kojima je administrator dodelio ulogu, i to u obimu koji ta uloga dozvoljava."),
        ]),
        ("6. Zadržavanje i brisanje podataka", [
            Part(text: "Podaci se čuvaju dok su potrebni za rad tima. Administrator u svakom trenutku može da obriše kontakt ili korisnički nalog. Obrisan kontakt prvo ide u korpu, a trajnim brisanjem iz korpe brišu se i njegova istorija kontaktiranja, poslati mejlovi i zadaci. Za brisanje svojih podataka javi se na [info@fondigital.org](mailto:info@fondigital.org) i podaci će biti uklonjeni."),
        ]),
        ("7. Izmene politike", [
            Part(text: "Ako se ova politika izmeni, nova verzija se objavljuje na ovoj stranici sa novim datumom poslednje izmene."),
        ]),
    ]

    var body: some View {
        CardScroll {
            Text("Poslednja izmena: 22. decembar 2026.").font(.footnote).foregroundStyle(Color.mutedText)
            ForEach(Self.sections, id: \.title) { section in
                Card(title: section.title) {
                    ForEach(section.parts.indices, id: \.self) { index in
                        let part = section.parts[index]
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            if part.isItem { Text("•").foregroundStyle(Color.mutedText) }
                            Text(part.text)
                        }
                        .font(.subheadline)
                    }
                }
            }
        }
        .navigationTitle("Politika privatnosti")
        .navigationBarTitleDisplayMode(.inline)
    }
}
