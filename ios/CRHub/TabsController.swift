import Combine
import UIKit

/// Donja traka. Stavke zavise od uloge i stižu sa sajta; poslednja je pretraga,
/// u kojoj su i sve ostale strane.
final class TabsController: UITabBarController {
    private(set) static weak var current: TabsController?

    private static let searchId = "search"

    private var pages: [String: WebViewController] = [:]
    private var stacks: [String: UINavigationController] = [:]
    private var items: [String: UITab] = [:]
    private var shownLinks: [NavLink] = []
    private var observers: [AnyCancellable] = []
    private let initialPath: String?

    private let search = SearchViewController()
    private lazy var searchTab: UISearchTab = {
        let stack = UINavigationController(rootViewController: search)
        let tab = UISearchTab(
            title: "Pretraga",
            image: UIImage(systemName: "magnifyingglass"),
            identifier: Self.searchId
        ) { _ in stack }
        // Prvo se vidi spisak strana; tastatura tek na dodir polja
        tab.automaticallyActivatesSearch = false
        return tab
    }()

    init(initialPath: String?) {
        self.initialPath = initialPath
        super.init(nibName: nil, bundle: nil)
        Self.current = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        delegate = self
        // Pri listanju se traka skupi i ostavi više mesta sadržaju
        tabBarMinimizeBehavior = .onScrollDown

        rebuild()
        let start = pages["/inbox"] == nil ? shownLinks[0].href : "/inbox"
        if let initialPath, let link = link(for: initialPath) {
            page(link.href).open(initialPath)
            select(link.href)
        } else {
            select(start)
            if let initialPath { open(initialPath) }
        }
        selectedPage?.onReady = { [weak self] in self?.preload() }

        observers = [
            Shell.shared.$state.dropFirst().receive(on: DispatchQueue.main).sink { [weak self] _ in self?.rebuild() },
            Shell.shared.$notifications.receive(on: DispatchQueue.main).sink { [weak self] state in
                let count = state?.inboxUnread ?? 0
                self?.tab(forIdentifier: "/inbox")?.badgeValue = count > 0 ? "\(count)" : nil
            },
            NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification).sink { [weak self] _ in
                self?.selectedPage?.becameActive()
                Push.shared.recheck()
            },
        ]
    }

    // MARK: Stavke

    private func rebuild() {
        let links = Shell.shared.tabs
        guard links.map(\.href) != shownLinks.map(\.href) else { return }
        let selected = selectedTab?.identifier
        shownLinks = links

        setTabs(links.map(item) + [searchTab], animated: false)
        if let selected { select(selected) }
    }

    /// Ista strana ne sme da bude u dve stavke (UIKit tada gasi aplikaciju),
    /// pa se stavka pravi jednom i koristi i kad se traka promeni.
    private func item(_ link: NavLink) -> UITab {
        if let item = items[link.href] { return item }
        let stack = stack(link.href)
        let item = UITab(title: link.label, image: UIImage(systemName: link.symbol), identifier: link.href) { _ in stack }
        items[link.href] = item
        return item
    }

    private func stack(_ href: String) -> UINavigationController {
        if let stack = stacks[href] { return stack }
        let page = WebViewController(path: href)
        let stack = UINavigationController(rootViewController: page)
        pages[href] = page
        stacks[href] = stack
        return stack
    }

    private func page(_ href: String) -> WebViewController {
        _ = stack(href)
        return pages[href]!
    }

    private func select(_ id: String) {
        if let tab = tab(forIdentifier: id) { selectedTab = tab }
    }

    private var selectedPage: WebViewController? {
        (selectedTab?.identifier).flatMap { pages[$0] }
    }

    /// Strana preko koje trake mogu da pozovu server.
    var readyPage: WebViewController? {
        if let page = selectedPage, page.isReady { return page }
        return pages.values.first(where: \.isReady) ?? search.spare(ifReady: true)
    }

    /// Ostale stavke se učitavaju jedna po jedna, kad je prva već na ekranu,
    /// pa se posle otvaraju odmah.
    private func preload() {
        Task {
            for link in Shell.shared.tabs {
                page(link.href).start()
                try? await Task.sleep(for: .milliseconds(400))
            }
            search.prepareSpare()
        }
    }

    // MARK: Otvaranje

    /// Stavka kojoj putanja pripada. Poruka iz obaveštenja ide preko
    /// /api/inbox/…/open, koje prvo prelazi na njen projekat.
    private func link(for path: String) -> NavLink? {
        let target = path.hasPrefix("/api/inbox/") ? "/inbox" : path
        return shownLinks.first { link in
            target == link.href || ["/", "?"].contains { target.hasPrefix(link.href + $0) }
        }
    }

    func open(_ path: String) {
        presentedViewController?.dismiss(animated: true)
        if let link = link(for: path) {
            select(link.href)
            stacks[link.href]?.popToRootViewController(animated: false)
            page(link.href).open(path)
        } else {
            select(Self.searchId)
            search.open(path)
        }
    }

    func refreshInbox() {
        pages["/inbox"]?.refresh()
    }

    /// Projekat važi za celu aplikaciju, pa se osvežavaju i stavke u pozadini.
    func projectChanged(from source: WebViewController) {
        for page in pages.values where page !== source { page.refresh() }
    }
}

extension TabsController: UITabBarControllerDelegate {
    func tabBarController(_ controller: UITabBarController, shouldSelectTab tab: UITab) -> Bool {
        guard tab == selectedTab else { return true }
        if let stack = stacks[tab.identifier], stack.viewControllers.count == 1 {
            pages[tab.identifier]?.reselected()
            return false
        }
        return true
    }
}
