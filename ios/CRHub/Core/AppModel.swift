import SwiftUI
import UserNotifications

enum AppTab: Hashable {
    case page(Page), menu
}

/// Strane iz menija, istim redom kao na sajtu (lib/nav.ts)
enum Page: String, Hashable, CaseIterable, Identifiable {
    case home, contacts, myContacts, companies, emails, campaigns, inbox, tasks, analytics
    case accounts, users, templates, projects, categories, tags, history, trash, privacy

    var id: String { rawValue }

    var title: String {
        switch self {
        case .home: "Početna"
        case .contacts: "Kontakti"
        case .myContacts: "Moji kontakti"
        case .companies: "Firme"
        case .emails: "Mejlovi"
        case .campaigns: "Kampanje"
        case .inbox: "Inbox"
        case .tasks: "Zadaci"
        case .analytics: "Analitika"
        case .accounts: "Email nalozi"
        case .users: "Korisnici"
        case .templates: "Mejl šabloni"
        case .projects: "Projekti"
        case .categories: "Kategorije"
        case .tags: "Oznake interesovanja"
        case .history: "Istorija izmena"
        case .trash: "Korpa"
        case .privacy: "Politika privatnosti"
        }
    }

    /// Na donjoj traci nema mesta za ceo naziv
    var barTitle: String {
        switch self {
        case .myContacts: "Kontakti"
        case .accounts: "Nalozi"
        case .templates: "Šabloni"
        case .tags: "Oznake"
        case .history: "Istorija"
        default: title
        }
    }

    var symbol: String {
        switch self {
        case .home: "house"
        case .contacts, .myContacts: "person.2"
        case .companies: "building.2"
        case .emails: "envelope"
        case .campaigns: "megaphone"
        case .inbox: "tray"
        case .tasks: "checklist"
        case .analytics: "chart.bar"
        case .accounts: "at"
        case .users: "person.badge.key"
        case .templates: "doc.text"
        case .projects: "folder"
        case .categories: "tag"
        case .tags: "sparkles"
        case .history: "clock.arrow.circlepath"
        case .trash: "trash"
        case .privacy: "hand.raised"
        }
    }

    var tint: Tint {
        switch self {
        case .home, .inbox, .history: .primary
        case .contacts, .myContacts, .templates: .sky
        case .companies, .projects: .indigo
        case .emails, .accounts: .teal
        case .campaigns: .orange
        case .tasks, .categories: .emerald
        case .analytics, .users: .violet
        case .tags: .pink
        case .trash: .red
        case .privacy: .slate
        }
    }

    static func main(for role: Role) -> [Page] {
        switch role {
        case .admin, .editor: [.home, .contacts, .companies, .emails, .campaigns, .inbox, .tasks, .analytics]
        case .user: [.home, .myContacts, .emails, .inbox, .tasks, .analytics]
        }
    }

    /// Donja traka dok je korisnik ne promeni
    static func defaultBar(for role: Role) -> [Page] {
        switch role {
        case .admin, .editor: [.contacts, .campaigns, .inbox, .tasks]
        case .user: [.myContacts, .emails, .inbox, .tasks]
        }
    }

    static func settings(for role: Role) -> [Page] {
        role == .admin ? [.accounts, .users, .templates, .projects, .categories, .tags, .history, .trash] : []
    }

    static func all(for role: Role) -> [Page] {
        main(for: role) + settings(for: role)
            // Urednik do naloga stiže sa strane Kampanje
            + (role == .editor ? [.accounts] : [])
    }
}

enum Route: Hashable {
    case page(Page)
    case contact(Int)
    case company(String)
    /// Šablon sa strane Mejl šabloni, ako treba da uđe u niz
    case campaign(Int, template: Int? = nil)
    case tabBar
    case message(Int)
    case userStats(Int, String)
}

/// Stanje cele aplikacije: ko je prijavljen, na kom je projektu, gde se nalazi.
@MainActor
@Observable
final class AppModel {
    static let shared = AppModel()

    enum Phase: Equatable {
        case signedOut
        case pending(String)
        case ready
    }

    enum Theme: String, CaseIterable, Identifiable {
        case system, light, dark

        var id: String { rawValue }
        var label: String {
            switch self {
            case .system: "Kao telefon"
            case .light: "Svetla"
            case .dark: "Tamna"
            }
        }
        var style: UIUserInterfaceStyle {
            switch self {
            case .system: .unspecified
            case .light: .light
            case .dark: .dark
            }
        }
    }

    private static let sessionKey = "session"
    private static let themeKey = "theme"
    private static let barKey = "bar"
    /// Peto mesto je uvek Meni sa pretragom
    static let barLimit = 4

    private(set) var phase: Phase = .signedOut
    private(set) var session: SessionInfo?
    private(set) var sessionError: String?
    var notifications: NotificationsState?

    /// Raste posle svake uspešne izmene; otvoreni ekrani se tada osvežavaju
    private(set) var revision = 0
    private(set) var isSwitchingProject = false

    /// Strane na donjoj traci po izboru korisnika; prazno znači podrazumevane
    private var chosenBar: [Page]
    var bar: [Page] {
        get {
            // Uloga može da se promeni pa neka izabrana strana više nije dostupna
            let allowed = Page.all(for: role)
            let pages = chosenBar.filter { allowed.contains($0) }.prefix(Self.barLimit)
            return pages.isEmpty ? Page.defaultBar(for: role) : Array(pages)
        }
        set {
            chosenBar = newValue == Page.defaultBar(for: role) ? [] : newValue
            UserDefaults.standard.set(chosenBar.map(\.rawValue), forKey: Self.barKey)
            keepTabOnBar()
        }
    }

    var tab: AppTab = .menu
    var paths: [AppTab: [Route]] = [:]
    /// Otvoren prozor zvonca ili naloga; adresa iz obaveštenja ga zatvara
    var isShowingNotifications = false

    var theme: Theme {
        didSet {
            UserDefaults.standard.set(theme.rawValue, forKey: Self.themeKey)
            applyTheme()
        }
    }

    private var pendingPath: String?
    @ObservationIgnored private var refreshing: Task<Void, Never>?

    private init() {
        theme = Theme(rawValue: UserDefaults.standard.string(forKey: Self.themeKey) ?? "") ?? .system
        chosenBar = (UserDefaults.standard.stringArray(forKey: Self.barKey) ?? []).compactMap(Page.init)
        if let data = UserDefaults.standard.data(forKey: Self.sessionKey) {
            session = try? JSONDecoder().decode(SessionInfo.self, from: data)
        }
        Session.shared.start()
        phase = Session.shared.isSignedIn ? .ready : .signedOut
        tab = .page(bar[0])
    }

    var me: Me? { session?.me }
    var role: Role { session?.me.role ?? .user }
    var isAdmin: Bool { role == .admin }
    var isManager: Bool { role != .user }
    var categories: [LabelOption] { session?.categories ?? [] }
    var tags: [LabelOption] { session?.tags ?? [] }
    var inboxUnread: Int { notifications?.inboxUnread ?? session?.inboxUnread ?? 0 }

    /// Keš važi za jednog korisnika na jednom projektu
    var scope: String { "\(session?.me.id ?? 0)/\(session?.project?.id ?? 0)" }

    // MARK: Prijava

    func start() async {
        guard phase == .ready else { return }
        await refresh()
        await Session.shared.renew()
    }

    func signedIn() async {
        sessionError = nil
        await refreshSession()
        if case .pending = phase { return }
        guard session != nil else { return }
        tab = .page(bar[0])
        withAnimation { phase = .ready }
        await refreshNotifications()
    }

    /// Dugme „Odjavi se”
    func signOut() async {
        // Telefon više ne dobija obaveštenja ovog naloga
        _ = try? await API.call("disablePush", [])
        signedOut()
    }

    func signedOut() {
        guard phase != .signedOut else { return }
        Session.shared.signedOut()
        Push.shared.signedOut()
        Cache.clear()
        session = nil
        notifications = nil
        paths = [:]
        UserDefaults.standard.removeObject(forKey: Self.sessionKey)
        let center = UNUserNotificationCenter.current()
        center.setBadgeCount(0)
        center.removeAllDeliveredNotifications()
        withAnimation { phase = .signedOut }
    }

    func becamePending(_ email: String) {
        withAnimation { phase = .pending(email) }
    }

    // MARK: Osvežavanje

    /// Pokretanje i povratak u aplikaciju traže isto u istom trenutku, pa drugi
    /// poziv čeka prvi umesto da pita server još jednom.
    func refresh() async {
        if let refreshing { return await refreshing.value }
        let task = Task {
            async let session: Void = refreshSession()
            async let notifications: Void = refreshNotifications()
            _ = await (session, notifications)
        }
        refreshing = task
        await task.value
        refreshing = nil
    }

    func refreshSession() async {
        do {
            let data = try await API.screen("sesija", [:])
            let fresh = try await API.decode(SessionInfo.self, from: data)
            let wasFirst = session == nil
            if fresh != session {
                session = fresh
                keepTabOnBar()
                UserDefaults.standard.set(try? JSONEncoder().encode(fresh), forKey: Self.sessionKey)
            }
            sessionError = nil
            if case .pending = phase { withAnimation { phase = .ready } }
            if wasFirst { revision += 1 }
            Push.shared.activate()
            if let path = pendingPath {
                pendingPath = nil
                open(path)
            }
        } catch is CancellationError {
        } catch {
            sessionError = error.localizedDescription
        }
    }

    func refreshNotifications() async {
        guard
            let data = try? await API.get("/api/notifications"),
            let fresh = try? await API.decode(NotificationsState.self, from: data)
        else { return }
        notifications = fresh
        guard let badge = fresh.badge else { return }
        try? await UNUserNotificationCenter.current().setBadgeCount(badge)
        if badge == 0 { Push.shared.clear() }
    }

    // MARK: Radnje

    /// Poziva server akciju, javi ishod i osveži otvorene ekrane.
    @discardableResult
    func run(_ name: String, _ args: Any?..., success: String? = nil) async -> Bool {
        do {
            let data = try await API.call(name, args)
            let message = try? API.decoder.decode(Message.self, from: data).message
            finished(success ?? message ?? nil)
            return true
        } catch {
            Toast.show(error.localizedDescription, .error)
            return false
        }
    }

    private struct Message: Decodable { let message: String? }

    /// Nešto je izmenjeno; brojke i liste na svim ekranima možda više nisu iste
    func finished(_ message: String?) {
        if let message = message?.filled { Toast.show(message) }
        revision += 1
    }

    func switchProject(_ project: Project) async {
        guard project.id != session?.project?.id, !isSwitchingProject else { return }
        isSwitchingProject = true
        defer { isSwitchingProject = false }
        do {
            _ = try await API.call("setActiveProject", [project.slug])
            paths = [:]
            await refreshSession()
            finished("Projekat: \(project.name)")
            await refreshNotifications()
        } catch {
            Toast.show(error.localizedDescription, .error)
        }
    }

    // MARK: Kretanje

    func path(_ tab: AppTab) -> Binding<[Route]> {
        Binding { self.paths[tab] ?? [] } set: { self.paths[tab] = $0 }
    }

    private func keepTabOnBar() {
        if case .page(let page) = tab, !bar.contains(page) { tab = .page(bar[0]) }
    }

    /// Otvara na trenutnoj stavci donje trake
    func push(_ route: Route) {
        paths[tab, default: []].append(route)
    }

    /// Putanja sa sajta („/inbox?m=12”), iz obaveštenja ili sa servera.
    func open(_ path: String) {
        guard phase == .ready, session != nil else {
            pendingPath = path
            return
        }
        isShowingNotifications = false
        let components = URLComponents(string: path)
        let parts = (components?.path ?? path).split(separator: "/").map {
            String($0).removingPercentEncoding ?? String($0)
        }
        let id = parts.count > 1 ? Int(parts[1]) : nil

        switch parts.first {
        case "api" where parts.count > 2 && parts[1] == "inbox":
            if let message = Int(parts[2]) { Task { await openMessage(message) } } else { show(.inbox) }
        case "inbox":
            let message = components?.queryItems?.first { $0.name == "m" }?.value.flatMap(Int.init)
            if let message { Task { await openMessage(message) } } else { show(.inbox) }
        case "contacts": show(contacts, id.map { [.contact($0)] } ?? [])
        case "moji-kontakti": show(contacts)
        case "mejlovi": show(.emails)
        case "zadaci": show(.tasks)
        case "firme": show(.companies, parts.count > 1 ? [.company(parts[1])] : [])
        case "kampanje" where parts.count > 1 && parts[1] == "nalozi": show(.accounts)
        case "kampanje": show(.campaigns, id.map { [.campaign($0)] } ?? [])
        case "analitika": show(.analytics)
        case "admin" where parts.count > 1 && parts[1] == "mejlovi" && isAdmin: show(.templates)
        case "admin":
            tab = .menu
            paths[.menu] = []
        default: show(.home)
        }
    }

    private var contacts: Page { isManager ? .contacts : .myContacts }

    /// Strana koja nije na donjoj traci otvara se iz Menija
    private func show(_ page: Page, _ routes: [Route] = []) {
        let isOnBar = bar.contains(page)
        tab = isOnBar ? .page(page) : .menu
        paths[tab] = isOnBar ? routes : [.page(page)] + routes
    }

    private func openMessage(_ id: Int) async {
        do {
            _ = try await API.call("iosOpenMessage", [id])
            let before = session?.project?.id
            await refreshSession()
            if before != session?.project?.id {
                paths = [:]
                revision += 1
            }
            show(.inbox, [.message(id)])
        } catch {
            show(.inbox)
            Toast.show(error.localizedDescription, .error)
        }
    }

    func applyTheme() {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            scene.windows.forEach {
                $0.overrideUserInterfaceStyle = theme.style
                // Meniji i donja traka ne nasleđuju boju iz SwiftUI-ja
                $0.tintColor = UIColor(named: "AccentColor")
            }
        }
    }
}
