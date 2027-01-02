import XCTest

class Base: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.ostojal.crhub")
    let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    var prefix: String { "" }
    var n = 0

    override func setUp() {
        continueAfterFailure = true
        app.launchEnvironment["CRHUB_URL"] = "http://localhost:3000"
        app.launchEnvironment["CRHUB_SESSION"] = try! String(contentsOfFile: "/tmp/session.txt", encoding: .utf8)
        app.launch()
        let allow = board.buttons["Allow"]
        _ = app.tabBars.firstMatch.waitForExistence(timeout: 20)
        if allow.waitForExistence(timeout: 15) { allow.tap() }
        sleep(2)
    }

    func shot(_ name: String) {
        n += 1
        let t = Date(); while app.activityIndicators.firstMatch.exists, Date().timeIntervalSince(t) < 20 { usleep(300_000) }
        if Date().timeIntervalSince(t) > 1.5 { note("cekanje \(name): \(Int(Date().timeIntervalSince(t)))s") }
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot(), quality: .medium)
        a.name = String(format: "%@%02d-%@", prefix, n, name); a.lifetime = .keepAlways; add(a)
        if app.state == .notRunning { note("PAD posle \(name)"); app.launch(); sleep(3) }
        for bad in ["Nešto nije u redu", "nije mogao", "Odgovor servera", "Pokušaj ponovo"] where app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", bad)).firstMatch.exists { note("GRESKA \(name): \(bad)") }
    }
    func note(_ s: String) { print("SMOKE \(prefix) \(s)") }

    @discardableResult func tap(_ label: String, in q: XCUIElementQuery? = nil, wait: Double = 4, _ pause: UInt32 = 1) -> Bool {
        let p = NSPredicate(format: "label BEGINSWITH %@", label)
        let e = (q ?? app.buttons).matching(p).firstMatch
        guard e.waitForExistence(timeout: wait) else { note("nema „\(label)”"); return false }
        if e.isHittable { e.tap() } else { e.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5)).tap() }
        sleep(pause); return true
    }
    func type(_ t: String) { if app.keyboards.firstMatch.waitForExistence(timeout: 4) { app.typeText(t); sleep(1) } else { note("nema tastature za \(t)") } }
    func web(_ name: String, _ has: String) { let t = Date(); let e = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", has, has)).firstMatch; let ok = e.waitForExistence(timeout: 25); note("web \(name): \(ok) posle \(Int(Date().timeIntervalSince(t)))s"); sleep(1) }
    func text(_ label: String) -> Bool { tap(label, in: app.staticTexts) }
    func back() { let b = app.navigationBars.buttons.element(boundBy: 0); if b.exists { b.tap(); sleep(1) } }
    func close() { for l in ["Otkaži", "Odustani", "Zatvori"] { let b = app.buttons[l].firstMatch; if b.exists && b.isHittable { b.tap(); sleep(1); let o = app.buttons["Odbaci"].firstMatch; if o.exists { o.tap(); sleep(1) }; return } }; app.swipeDown(velocity: .fast); sleep(1) }
    func tab(_ name: String) { tap(name, in: app.tabBars.buttons) }
    func menu(_ page: String) { app.terminate(); app.launch(); sleep(2); tab("Meni"); for _ in 0..<3 { let e = app.staticTexts[page].firstMatch; if e.exists, e.frame.maxY < 740 { break }; app.swipeUp(velocity: .slow); sleep(1) }; _ = text(page); sleep(1) }
    func down(_ name: String) { app.swipeUp(); sleep(1); shot(name) }
}

final class A: Base {
    override var prefix: String { "A" }
    func test() {
        shot("inbox"); down("inbox-dole"); app.swipeDown(); app.swipeDown()
        if text("Marko Petrović") || text("Ana Nikolić") { sleep(1); shot("poruka"); if tap("Prikaži originalni") { web("original", "pozivu"); shot("poruka-original") }; if tap("Odgovori") { sleep(4); if !app.keyboards.firstMatch.exists { app.webViews.firstMatch.tap() }; type("Hvala na odgovoru, predlazem sastanak u sredu."); shot("odgovor"); close() }; back() }
        if tap("Obaveštenja") { shot("obavestenja"); app.swipeUp(); down("obavestenja-dole"); close() }
        if tap("Projekat:") { shot("projekti-meni"); app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.9)).tap(); sleep(1) }
        tab("Kontakti"); sleep(1); shot("kontakti"); 
        if text("Maja Radić") { sleep(1); shot("kontakt"); if tap("Mejl", in: app.scrollViews.buttons) { web("pisanje", "a"); shot("pisanje"); let w = app.webViews.firstMatch; if w.exists { w.tap(); type("Proba "); shot("pisanje-tastatura") }; close() }; down("kontakt-dole"); app.swipeUp(); down("kontakt-dno"); back() }
        if tap("Još") && tap("Izaberi više") { for i in 2..<5 { let c = app.cells.element(boundBy: i); if c.exists { c.tap() } }; sleep(1); shot("izbor"); if tap("Evidentiraj") { shot("evidentiraj"); close() }; tap("Gotovo") }
        if tap("Još") && tap("Novi kontakt") { shot("novi-kontakt"); close() } else { shot("kontakti-radnje"); note(app.navigationBars.buttons.allElementsBoundByIndex.map(\.label).description) }
        tab("Mejlovi"); sleep(1); shot("mejlovi"); down("mejlovi-dole")
        app.swipeDown(); app.swipeDown(); sleep(1)
        if tap("Pošalji follow up") { web("pisanje", "a"); shot("pisanje"); down("pisanje-dole"); let w = app.webViews.firstMatch; if w.exists { w.tap(); sleep(1); type("Proba "); shot("pisanje-tastatura") }; close() }
        tab("Zadaci"); sleep(1); shot("zadaci"); if tap("Novi zadatak") { shot("novi-zadatak"); close() }
        tab("Meni"); shot("meni"); down("meni-dole")
        let f = app.searchFields.firstMatch; if f.exists { f.tap(); f.typeText("delta"); sleep(2); shot("pretraga") }
        XCUIDevice.shared.press(.home); sleep(1); try? "1".write(toFile: "/tmp/push1", atomically: true, encoding: .utf8)
        sleep(4); shot("push")
        let banner = board.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Ana Nikoli'")).firstMatch
        if banner.waitForExistence(timeout: 15) { banner.tap(); sleep(5); shot("otvoreno-iz-obavestenja") } else { note("nema obavestenja"); note(FileManager.default.fileExists(atPath: "/tmp/push1").description) }
    }
}

final class B: Base {
    override var prefix: String { "B" }
    func test() {
        menu("Kampanje"); shot("kampanje")
        if text("Partneri DigiHack 2027") {
            sleep(1); shot("kampanja"); down("kampanja-dole"); app.swipeUp(); down("kampanja-dno")
            tap("Niz"); sleep(1); shot("niz")
            if tap("Uredi niz") { shot("niz-uredjivanje"); if text("Korak 1") { web("korak", "Zdravo"); shot("korak"); if tap("Pregled", in: app.navigationBars.buttons) { web("pregled", "DigiHack tima"); shot("pregled"); close() }; let w = app.webViews.firstMatch; if w.exists { w.tap(); sleep(1); type("Proba "); shot("korak-tastatura") }; back() }; close() }
            if tap("Probni mejl") { shot("probni"); close() }
            tap("Leadovi"); sleep(1); shot("leadovi"); 
            let first = app.cells.element(boundBy: 3); if first.exists { first.swipeRight(); sleep(1); if tap("Zakaži") { shot("termin"); tap("Raspon datuma"); shot("termin-raspon"); close() } }
            if tap("Dodaj iz kontakata") { sleep(1); shot("dodaj-leadove"); close() }
            if tap("Uvezi CSV") { shot("uvoz"); close() }
            if tap("Izaberi više") { shot("leadovi-izbor"); tap("Izaberi sve"); shot("leadovi-svi"); tap("Gotovo") }
            tap("Podešavanja"); sleep(1); shot("kampanja-podesavanja"); app.swipeUp(); down("kampanja-podesavanja-dno")
        }
        menu("Kampanje"); if text("Mediji") { tap("Pokreni", in: app.navigationBars.buttons); sleep(2); shot("pokretanje"); close() }
        menu("Firme"); shot("tabla"); tap("Sve firme"); sleep(1); shot("firme"); if text("Delta") { sleep(1); shot("firma"); down("firma-dole"); back() }; tap("Duplikati"); sleep(1); shot("duplikati")
    }
}

final class C: Base {
    override var prefix: String { "C" }
    func test() {
        menu("Početna"); shot("pocetna"); down("pocetna-dole")
        menu("Analitika"); shot("analitika"); app.swipeUp(); down("analitika-dole")
        menu("Email nalozi"); shot("nalozi"); if tap("Radnje za kampanje") { shot("nalog-meni"); if tap("Podešavanja") { shot("nalog-podesavanja"); down("nalog-podesavanja-dole"); close() } }
        if tap("Dodaj nalog") { if tap("Dodaj SMTP") { shot("smtp"); close() } }; down("blokirani")
        menu("Korisnici"); shot("korisnici"); if tap("Dodaj korisnika") { shot("novi-korisnik"); close() }
        menu("Mejl šabloni"); shot("sabloni"); if text("Poziv na partnerstvo") { web("sablon", "pozivamo"); shot("sablon"); close() }; down("sabloni-dole"); app.swipeUp(); down("podsetnici")
        menu("Projekti"); shot("projekti")
        menu("Kategorije"); shot("kategorije"); if tap("Nova kategorija") { shot("nova-kategorija"); close() }
        menu("Oznake"); shot("oznake")
        menu("Istorija izmena"); shot("istorija")
        menu("Korpa"); shot("korpa")
        tab("Meni"); app.swipeDown(); app.swipeDown(); if text("Test Korisnik") { shot("nalog"); tap("Tamna"); sleep(1); shot("nalog-tamno"); if tap("Politika privatnosti") { shot("privatnost"); back() }; close() }
        tab("Inbox"); sleep(1); shot("inbox-tamno"); tab("Kontakti"); sleep(1); shot("kontakti-tamno")
        menu("Kampanje"); _ = text("Partneri DigiHack 2027"); sleep(1); shot("kampanja-tamno")
    }
}
