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
    func bar() -> String { app.tabBars.buttons.allElementsBoundByIndex.map(\.label).joined(separator: ", ") }
    func test() {
        note("traka: \(bar())"); shot("pocetak")
        tab("Kampanje"); sleep(1); shot("kampanje"); tab("Inbox"); sleep(1); shot("inbox")
        tab("Meni"); shot("meni"); down("meni-dole")
        if text("Donja traka") {
            shot("traka"); tap("Skloni Kampanje"); note("posle sklanjanja: \(bar())")
            tap("Dodaj Mejlovi"); note("posle dodavanja: \(bar())"); shot("traka-mejlovi")
            tap("Skloni Inbox"); tap("Dodaj Mejl šabloni"); note("bez inboxa: \(bar())"); shot("traka-bez-inboxa")
            let handles = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Reorder'"))
            let h2 = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Reorder'"))
            let h = h2.count > 0 ? h2 : handles; note("rucice: \(h.count)")
            if h.count > 2 { h.element(boundBy: 2).press(forDuration: 0.6, thenDragTo: h.element(boundBy: 0)); sleep(1); note("posle prevlacenja: \(bar())") }
            shot("traka-red")
            tab("Šabloni"); sleep(1); shot("sabloni-na-traci")
            app.terminate(); app.launch(); sleep(3); note("posle pokretanja: \(bar())"); shot("ponovo")
            tab("Meni"); sleep(1); shot("meni-sa-inboxom")
            app.swipeUp(); _ = text("Donja traka"); app.swipeUp(); app.swipeUp(); shot("traka-dno")
            tap("Vrati podrazumevane"); note("vraceno: \(bar())"); shot("vraceno")
        }
    }
}

final class B: Base {
    override var prefix: String { "B" }
    func test() {
        menu("Mejl šabloni"); shot("sabloni")
        if tap("Koristi šablon Podsetnik") {
            sleep(1); shot("u-kampanju")
            if tap("Partneri DigiHack 2027") || text("Partneri DigiHack 2027") {
                sleep(4); shot("gde")
                if tap("Novi follow up na kraju") { web("ubacen", "proverim"); shot("ubacen"); if tap("Još", in: app.navigationBars.buttons) { tap("Sačuvaj niz"); sleep(2); shot("sacuvan") }; back(); shot("niz-uredjivanje"); close() }
                sleep(1); shot("niz")
            }
        }
        tab("Kampanje"); sleep(1); if text("Partneri DigiHack 2027") {
            tap("Niz"); sleep(1); if tap("Uredi niz"), text("Korak 1") {
                web("korak", "Zdravo"); if tap("Šabloni", in: app.navigationBars.buttons) {
                    shot("meni-sablona"); tap("Poziv na partnerstvo"); shot("zameni"); tap("Zameni šablonom"); web("zamenjen", "pozivamo"); shot("zamenjen")
                }
                if tap("Šabloni", in: app.navigationBars.buttons), tap("Sačuvaj korak kao šablon") { web("kao-sablon", "pozivamo"); shot("kao-sablon"); tap("Sačuvaj", in: app.navigationBars.buttons); sleep(2); shot("posle-cuvanja") }
                if tap("Šabloni", in: app.navigationBars.buttons) { shot("meni-posle"); if tap("Uredi šablone") { sleep(1); shot("uredi-sablone"); close() } }
                back(); close()
            }
        }
        menu("Mejl šabloni"); if tap("Uzmi iz kampanje") { shot("uzmi"); _ = text("Partneri DigiHack 2027"); sleep(1); shot("uzmi-mejl"); if text("Korak 1, varijanta A") { web("nacrt", "Zdravo"); shot("nacrt"); close() } }
        menu("Mejl šabloni"); if tap("Koristi šablon Podsetnik") { let f = app.textFields.firstMatch; f.tap(); f.typeText("Proba"); tap("Napravi i ubaci"); web("nova", "proverim"); shot("nova") }
    }
}
