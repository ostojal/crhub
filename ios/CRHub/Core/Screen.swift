import SwiftUI

@MainActor
protocol Loadable: AnyObject {
    var loadedAt: Date? { get }
    var loadedRevision: Int { get }
    var isLoading: Bool { get }
    var loadingRevision: Int { get }
    func load() async
}

/// Podaci jednog ekrana: prvo iz keša, pa sa servera.
@MainActor
@Observable
final class Screen<Value: Decodable>: Loadable {
    private let name: String
    private(set) var query: [String: String]

    /// Menja se i iz ekrana, kad izmena treba da se vidi pre odgovora servera
    var value: Value?
    private(set) var error: String?
    private(set) var isLoading = false

    @ObservationIgnored private(set) var loadedAt: Date?
    @ObservationIgnored private(set) var loadedRevision = -1
    @ObservationIgnored private(set) var loadingRevision = -1
    @ObservationIgnored private var shownKey: String
    @ObservationIgnored private var ticket = 0

    init(_ name: String, _ query: [String: String?] = [:]) {
        self.name = name
        self.query = query.compactMapValues(\.self)
        shownKey = ""
        shownKey = key
        value = Cache.inMemory(shownKey)
    }

    private var key: String {
        let parameters = query.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: "&")
        return "\(AppModel.shared.scope)|\(name)?\(parameters)"
    }

    /// Drugi filter na istom ekranu. Dok podaci ne stignu, ostaju stari.
    func show(_ query: [String: String?]) async {
        let query = query.compactMapValues(\.self)
        guard query != self.query else { return }
        self.query = query
        await load()
    }

    func load() async {
        ticket += 1
        let mine = ticket
        let key = key
        let revision = AppModel.shared.revision
        loadingRevision = revision
        isLoading = true
        if key != shownKey || value == nil {
            // Drugi projekat ili filter: ako u kešu nema ničega, stari podaci
            // drugog projekta ne smeju da ostanu
            let cached = await Cache.read(Value.self, key)
            guard mine == ticket else { return }
            if let cached {
                value = cached
            } else if key.prefix(while: { $0 != "|" }) != shownKey.prefix(while: { $0 != "|" }) {
                value = nil
            }
            shownKey = key
        }

        do {
            let data = try await API.screen(name, query)
            let fresh = try await API.decode(Value.self, from: data)
            guard mine == ticket else { return }
            Cache.write(key, fresh, data)
            value = fresh
            error = nil
            loadedAt = .now
            loadedRevision = revision
        } catch is CancellationError {
            guard mine == ticket else { return }
        } catch {
            guard mine == ticket else { return }
            self.error = error.localizedDescription
        }
        isLoading = false
    }
}

protocol PageResponse: Decodable {
    associatedtype Item: Identifiable
    var items: [Item] { get }
    var page: Int { get }
    var pageCount: Int { get }
}

/// Spisak koji se dok se lista sam dopunjava, umesto strana 1, 2, 3.
@MainActor
@Observable
final class PagedScreen<Page: PageResponse>: Loadable {
    private let name: String
    private(set) var query: [String: String]

    /// Poslednja učitana strana: brojke i filteri koji važe za ceo spisak
    private(set) var info: Page?
    var items: [Page.Item]?
    private(set) var error: String?
    private(set) var isLoading = false

    @ObservationIgnored private(set) var loadedAt: Date?
    @ObservationIgnored private(set) var loadedRevision = -1
    @ObservationIgnored private(set) var loadingRevision = -1
    @ObservationIgnored private var shownKey: String
    @ObservationIgnored private var ticket = 0
    @ObservationIgnored private var pages = 1
    @ObservationIgnored private var isLoadingMore = false

    init(_ name: String, _ query: [String: String?] = [:]) {
        self.name = name
        self.query = query.compactMapValues(\.self)
        shownKey = ""
        shownKey = key
        if let cached: Page = Cache.inMemory(shownKey) {
            info = cached
            items = cached.items
        }
    }

    private var key: String {
        let parameters = query.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: "&")
        return "\(AppModel.shared.scope)|\(name)?\(parameters)"
    }

    var hasMore: Bool { pages < (info?.pageCount ?? 1) }

    func show(_ query: [String: String?]) async {
        let query = query.compactMapValues(\.self)
        guard query != self.query else { return }
        self.query = query
        pages = 1
        await load()
    }

    func load() async {
        ticket += 1
        let mine = ticket
        let key = key
        let revision = AppModel.shared.revision
        loadingRevision = revision
        isLoading = true
        if key != shownKey || items == nil {
            let cached = await Cache.read(Page.self, key)
            guard mine == ticket else { return }
            if key != shownKey { pages = 1 }
            if let cached {
                info = cached
                items = cached.items
            } else if key.prefix(while: { $0 != "|" }) != shownKey.prefix(while: { $0 != "|" }) {
                info = nil
                items = nil
            }
            shownKey = key
        }

        do {
            // Posle izmene se osvežava sve što je već izlistano, da spisak ne
            // skoči na početak
            let wanted = pages
            async let first = API.screen(name, query)
            var rest: [Page] = []
            if wanted > 1 {
                for number in 2...wanted { rest.append(try await fetch(number)) }
            }
            let data = try await first
            let fresh = try await API.decode(Page.self, from: data)
            guard mine == ticket else { return }
            Cache.write(key, fresh, data)
            let all = [fresh] + rest.filter { $0.page > fresh.page }
            info = fresh
            items = unique(all.flatMap(\.items))
            pages = max(1, min(wanted, fresh.pageCount))
            error = nil
            loadedAt = .now
            loadedRevision = revision
        } catch is CancellationError {
            guard mine == ticket else { return }
        } catch {
            guard mine == ticket else { return }
            self.error = error.localizedDescription
        }
        isLoading = false
    }

    func loadMore() async {
        guard hasMore, !isLoading, !isLoadingMore else { return }
        isLoadingMore = true
        defer { isLoadingMore = false }
        let mine = ticket
        guard let next = try? await fetch(pages + 1), mine == ticket else { return }
        pages += 1
        items = unique((items ?? []) + next.items)
    }

    private func fetch(_ number: Int) async throws -> Page {
        var query = query
        query["page"] = "\(number)"
        return try await API.decode(Page.self, from: API.screen(name, query))
    }

    /// Red koji se u međuvremenu pomerio na sledeću stranu stigao bi dvaput
    private func unique(_ items: [Page.Item]) -> [Page.Item] {
        var seen = Set<Page.Item.ID>()
        return items.filter { seen.insert($0.id).inserted }
    }
}

/// Osvežava ekran kad se otvori, kad se na njega vrati, kad se nešto izmeni i
/// kad se aplikacija ponovo otvori.
private struct LiveModifier<Source: Loadable>: ViewModifier {
    let source: Source

    @Environment(\.scenePhase) private var phase
    @State private var isVisible = false

    func body(content: Content) -> some View {
        content
            .onAppear {
                isVisible = true
                refresh(after: 20)
            }
            .onDisappear { isVisible = false }
            .onChange(of: AppModel.shared.revision) { if isVisible { refresh(after: 0) } }
            .onChange(of: phase) { if phase == .active, isVisible { refresh(after: 20) } }
            .refreshable {
                async let session: Void = AppModel.shared.refresh()
                await source.load()
                await session
            }
    }

    private func refresh(after seconds: TimeInterval) {
        // Ekran se pri otvaranju javi i kad se pojavi i kad aplikacija postane aktivna
        guard !source.isLoading || source.loadingRevision != AppModel.shared.revision else { return }
        let isFresh = source.loadedAt.map { Date.now.timeIntervalSince($0) < seconds } ?? false
        guard !isFresh || source.loadedRevision != AppModel.shared.revision else { return }
        Task { await source.load() }
    }
}

extension View {
    func live(_ source: some Loadable) -> some View {
        modifier(LiveModifier(source: source))
    }
}
