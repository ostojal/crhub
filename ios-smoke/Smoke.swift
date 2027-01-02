import XCTest
final class Smoke: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.ostojal.crhub")
    let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    var n = 0
    func shot(_ name: String) {
        n += 1
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot(), quality: .medium)
        a.name = String(format: "%02d-%@", n, name); a.lifetime = .keepAlways; add(a)
    }
    func note(_ s: String) { print("SMOKE \(s)") }
    func testLogin() { app.launchEnvironment["CRHUB_URL"] = "http://localhost:3000"; app.launch(); sleep(3); shot("login") }
    func testZMain() {
        continueAfterFailure = true
        app.launchEnvironment["CRHUB_URL"] = "http://localhost:3000"
        app.launchEnvironment["CRHUB_SESSION"] = try! String(contentsOfFile: "/tmp/session.txt", encoding: .utf8)
        app.launch()
        let allow = board.buttons["Allow"]
        if allow.waitForExistence(timeout: 20) { shot("dozvola"); allow.tap() }
        sleep(3); shot("inbox")
        note("tabs: \(app.tabBars.buttons.allElementsBoundByIndex.map { $0.label + "|" + String(describing: $0.value ?? "") })")
        note("nav: \(app.navigationBars.buttons.allElementsBoundByIndex.map(\.label))")
        app.swipeUp(); sleep(1); shot("inbox-dole"); app.swipeDown(); app.swipeDown(); sleep(1)
        let msg = app.webViews.links.containing(NSPredicate(format: "label CONTAINS 'Marko'")).firstMatch
        if msg.waitForExistence(timeout: 5) { msg.tap(); sleep(2); shot("poruka") } else { note("nema poruke") }
        if app.navigationBars.buttons["Nazad"].exists { app.navigationBars.buttons["Nazad"].firstMatch.tap(); sleep(1); shot("nazad") } else { note("nema nazad") }
        for t in ["Kontakti", "Mejlovi", "Zadaci"] {
            let b = app.tabBars.buttons[t].firstMatch
            guard b.waitForExistence(timeout: 3) else { note("nema \(t)"); continue }
            b.tap(); usleep(400_000); shot("\(t)-odmah"); sleep(1); shot(t)
        }
        let add = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS 'zadatak'")).firstMatch
        if add.exists { add.tap(); sleep(2); shot("dijalog"); let c = app.webViews.buttons["Otkaži"].firstMatch; if c.exists { c.tap() }; sleep(1) }
        let search = app.tabBars.buttons["Pretraga"].firstMatch
        if search.exists { search.tap(); sleep(1); shot("pretraga") }
        let field = app.searchFields.firstMatch
        if field.waitForExistence(timeout: 3) { field.tap(); sleep(1); field.typeText("luka"); sleep(3); shot("rezultati") }
        let cell = app.cells.firstMatch
        if cell.exists { cell.tap(); usleep(700_000); shot("rezultat-odmah"); sleep(2); shot("rezultat") }
        let bell = app.navigationBars.buttons["Obaveštenja"].firstMatch
        if bell.exists { bell.tap(); sleep(2); shot("obavestenja"); app.swipeUp(); app.swipeUp(); sleep(1); shot("obavestenja-dole") } else { note("nema zvonca") }
        let probno = app.buttons["Pošalji probno obaveštenje"].firstMatch
        if probno.exists { probno.tap(); sleep(3); shot("probno") }
        if app.buttons["Zatvori"].firstMatch.exists { app.buttons["Zatvori"].firstMatch.tap(); sleep(1) }
        let acc = app.navigationBars.buttons["Nalog"].firstMatch
        if acc.exists { acc.tap(); sleep(1); shot("nalog"); app.buttons["Tema"].firstMatch.tap(); sleep(1); app.buttons["Tamna"].firstMatch.tap(); sleep(2); shot("tamna") }
        app.tabBars.buttons["Inbox"].firstMatch.tap(); sleep(2); shot("inbox-tamna")
        let proj = app.navigationBars.buttons.matching(NSPredicate(format: "label CONTAINS 'DigiHack'")).firstMatch
        if proj.exists { proj.tap(); sleep(1); shot("projekti"); app.buttons["GreenTour"].firstMatch.tap(); sleep(3); shot("greentour") } else { note("nema projekta"); note(app.navigationBars.debugDescription) }
        // obaveštenje stiže spolja (simctl push) dok čekamo
        XCUIDevice.shared.press(.home); note("CEKAM-PUSH"); try? "1".write(toFile: "/tmp/push1", atomically: true, encoding: .utf8)
        let banner = board.otherElements.matching(NSPredicate(format: "label CONTAINS 'Ana Nikoli'")).firstMatch
        if banner.waitForExistence(timeout: 20) { shot("push"); banner.press(forDuration: 1.5); sleep(2); shot("push-dugmad"); board.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.97)).tap(); sleep(1) } else { shot("nema-push") }
        shot("ikonica")
        try? "1".write(toFile: "/tmp/push2", atomically: true, encoding: .utf8)
        if banner.waitForExistence(timeout: 20) { banner.tap(); sleep(4); shot("otvoreno-iz-push") }
        app.terminate(); try? "1".write(toFile: "/tmp/push3", atomically: true, encoding: .utf8)
        if banner.waitForExistence(timeout: 20) { banner.tap(); sleep(6); shot("hladan-start-iz-push") }
    }
}
