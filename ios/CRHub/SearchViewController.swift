import Combine
import UIKit

/// Pretraga kontakata, kampanja i strana. Dok se ništa ne kuca, ovde su sve
/// strane koje nisu na donjoj traci.
final class SearchViewController: UITableViewController {
    private struct Row: Hashable {
        let title: String
        let detail: String?
        let symbol: String
        let path: String
    }

    private static let home = NavLink(
        href: "/", label: "Početna", description: "Pregled i analitika", icon: "home"
    )

    private lazy var source = Source(tableView: tableView) { table, indexPath, row in
        let cell = table.dequeueReusableCell(withIdentifier: "row", for: indexPath)
        var content = UIListContentConfiguration.subtitleCell()
        content.text = row.title
        content.secondaryText = row.detail
        content.secondaryTextProperties.color = .secondaryLabel
        content.image = UIImage(systemName: row.symbol)
        content.imageProperties.reservedLayoutSize.width = 30
        cell.contentConfiguration = content
        cell.accessoryType = .disclosureIndicator
        return cell
    }

    private var results: [(title: String, rows: [Row])] = []
    private var searching: Task<Void, Never>?
    private var observer: AnyCancellable?
    /// Prazna učitana strana koja čeka sledeći izbor, da se otvori odmah
    private var spare: WebViewController?

    init() {
        super.init(style: .insetGrouped)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        navigationItem.title = "Pretraga"
        navigationItem.largeTitleDisplayMode = .always
        navigationController?.navigationBar.prefersLargeTitles = true
        // Strana koja se otvori odavde nema veliki naslov
        navigationItem.backButtonDisplayMode = .minimal

        let controller = UISearchController(searchResultsController: nil)
        controller.searchResultsUpdater = self
        controller.obscuresBackgroundDuringPresentation = false
        controller.searchBar.placeholder = "Ime, firma, mejl ili kampanja"
        controller.searchBar.autocapitalizationType = .none
        controller.searchBar.autocorrectionType = .no
        navigationItem.searchController = controller
        navigationItem.hidesSearchBarWhenScrolling = false

        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "row")
        tableView.keyboardDismissMode = .onDrag
        source.defaultRowAnimation = .fade
        observer = Shell.shared.$state.receive(on: DispatchQueue.main).sink { [weak self] _ in self?.render() }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        prepareSpare()
    }

    // MARK: Otvaranje

    func spare(ifReady: Bool) -> WebViewController? {
        spare.flatMap { !ifReady || $0.isReady ? $0 : nil }
    }

    /// Politika privatnosti je najlakša strana na kojoj rade sve veze sa sajtom.
    func prepareSpare() {
        guard spare == nil, Session.shared.isSignedIn else { return }
        let page = WebViewController(path: "/privatnost")
        page.start()
        spare = page
    }

    func open(_ path: String) {
        let page = spare ?? WebViewController(path: path)
        if spare != nil { page.openFirst(path) }
        spare = nil
        page.navigationItem.largeTitleDisplayMode = .never
        navigationController?.popToRootViewController(animated: false)
        navigationController?.pushViewController(page, animated: true)
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        guard let row = source.itemIdentifier(for: indexPath) else { return }
        open(row.path)
    }

    // MARK: Spisak

    private var term: String {
        navigationItem.searchController?.searchBar.text?.trimmingCharacters(in: .whitespaces) ?? ""
    }

    private func render() {
        let links = [Self.home] + (Shell.shared.state?.links ?? [])
        let row = { (link: NavLink) in
            Row(title: link.label, detail: link.description, symbol: link.symbol, path: link.href)
        }
        var sections: [(title: String, rows: [Row])]
        if term.isEmpty {
            let rest = links.filter { $0.bottom != true }
            sections = [
                ("Strane", rest.filter { $0.group == nil }.map(row)),
                ("Podešavanja", rest.filter { $0.group != nil }.map(row)),
            ]
        } else {
            let matches = links.filter {
                "\($0.label) \($0.description)".localizedStandardContains(term)
            }
            sections = results + [("Strane", matches.prefix(4).map(row))]
        }
        sections.removeAll { $0.rows.isEmpty }

        var snapshot = NSDiffableDataSourceSnapshot<String, Row>()
        for section in sections {
            snapshot.appendSections([section.title])
            snapshot.appendItems(section.rows, toSection: section.title)
        }
        source.apply(snapshot, animatingDifferences: false)

        if sections.isEmpty, searching == nil {
            contentUnavailableConfiguration = UIContentUnavailableConfiguration.search()
        } else {
            contentUnavailableConfiguration = nil
        }
    }

    private final class Source: UITableViewDiffableDataSource<String, Row> {
        override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
            sectionIdentifier(for: section)
        }
    }
}

extension SearchViewController: UISearchResultsUpdating {
    private struct Found: Decodable {
        struct Contact: Decodable { let id: Int; let name: String; let detail: String? }
        struct Campaign: Decodable { let id: Int; let name: String }
        let contacts: [Contact]
        let campaigns: [Campaign]
    }

    func updateSearchResults(for searchController: UISearchController) {
        searching?.cancel()
        searching = nil
        let term = term
        guard term.count >= 2 else {
            results = []
            return render()
        }
        searching = Task {
            // Kratka zadrška dok se kuca
            try? await Task.sleep(for: .milliseconds(200))
            guard !Task.isCancelled else { return }
            let found = await find(term)
            guard !Task.isCancelled else { return }
            results = found.map { found in
                [
                    ("Kontakti", found.contacts.map {
                        Row(title: $0.name, detail: $0.detail, symbol: "person", path: "/contacts/\($0.id)")
                    }),
                    ("Kampanje", found.campaigns.map {
                        Row(title: $0.name, detail: nil, symbol: "megaphone", path: "/kampanje/\($0.id)")
                    }),
                ]
            } ?? []
            searching = nil
            render()
        }
        render()
    }

    private func find(_ term: String) async -> Found? {
        guard
            let page = TabsController.current?.readyPage,
            let value = try? await page.call("search", [term]),
            JSONSerialization.isValidJSONObject(value),
            let data = try? JSONSerialization.data(withJSONObject: value)
        else { return nil }
        return try? JSONDecoder().decode(Found.self, from: data)
    }
}
