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
        tab("Meni"); app.swipeUp()
        if text("Donja traka") {
            tap("Skloni Kampanje"); tap("Dodaj Mejlovi"); shot("dodat")
            let h = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Reorder'")); let g = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Reorder'"))
            let r = h.count > 0 ? h : g; note("rucice: \(h.count) \(g.count)")
            if r.count > 3 { r.element(boundBy: 3).press(forDuration: 0.8, thenDragTo: r.element(boundBy: 0)); sleep(1) }
            note("posle prevlacenja: \(bar())"); shot("prevuceno")
            tap("Skloni Inbox"); app.swipeUp(); sleep(1); tap("Dodaj Mejl šabloni"); note("sa sablonima: \(bar())"); shot("sa-sablonima")
            tab("Šabloni"); sleep(1); shot("sabloni-na-traci")
            tab("Meni"); sleep(1); back(); app.swipeDown(); shot("meni-sa-inboxom")
            tap("Inbox", in: app.staticTexts); sleep(1); shot("inbox-iz-menija")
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
        menu("Mejl šabloni"); if tap("Koristi šablon Podsetnik") { let f = app.textFields.firstMatch; f.tap(); f.typeText("Proba"); tap("Napravi i ubaci"); web("nova", "proverim"); shot("nova") }
    }
}
