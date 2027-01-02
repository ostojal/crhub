import SwiftUI

/// Svi kontakti, za admina i urednika.
struct ContactsView: View {
    private enum Sort: String, CaseIterable, Identifiable {
        case company = "", name = "name:asc", newest = "created_at:desc", city = "city:asc", job = "job_title:asc"

        var id: String { rawValue }
        var label: String {
            switch self {
            case .company: "Po firmi"
            case .name: "Po imenu"
            case .newest: "Najnoviji prvi"
            case .city: "Po gradu"
            case .job: "Po poziciji"
            }
        }
    }

    private let app = AppModel.shared

    @State private var screen = PagedScreen<ContactsPage>("kontakti")
    @State private var term = ""
    @State private var sort = Sort.company
    @State private var status: String?
    @State private var category: String?
    @State private var assignee: String?

    @State private var editMode = EditMode.inactive
    @State private var selection = Set<Int>()
    /// Izabrani kontakti i kad ih drugi filter skloni sa spiska
    @State private var known: [Int: Contact] = [:]
    @State private var sheet: ContactSheet?

    var body: some View {
        List(selection: $selection) {
            filters.barRow().selectionDisabled()
            if let contacts = screen.items {
                ForEach(contacts) { contact in
                    ContactRow(contact: contact)
                        .plainRow()
                        .tag(contact.id)
                        .contactMenu(contact, sheet: $sheet)
                }
                MoreRow(screen: screen).selectionDisabled()
            }
        }
        .pageList()
        .environment(\.editMode, $editMode)
        .overlay {
            if let items = screen.items {
                if items.isEmpty {
                    EmptyNote(title: "Nema kontakata", symbol: "person.2", text: isFiltered ? "Promeni pretragu ili filtere." : nil)
                        .allowsHitTesting(false)
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationTitle("Kontakti")
        .navigationSubtitle(screen.info.map { Format.count($0.count, "kontakt", "kontakta", "kontakata") } ?? "")
        .searchable(text: $term, prompt: "Ime, firma, mejl, grad…")
        .autocorrectionDisabled()
        .toolbar { toolbar }
        .toolbar(editMode.isEditing ? .hidden : .automatic, for: .tabBar)
        .live(screen)
        .task(id: filter) {
            // Dok se kuca, čeka se kratka pauza
            if term.trimmed != (screen.query["q"] ?? "") { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await screen.show(filter)
        }
        .onChange(of: selection) {
            for contact in screen.items ?? [] where selection.contains(contact.id) { known[contact.id] = contact }
        }
        .contactSheets($sheet, campaigns: screen.info?.campaigns ?? [], people: screen.info?.assignees ?? []) {
            withAnimation { stopSelecting() }
        }
    }

    private var isFiltered: Bool { !term.trimmed.isEmpty || status != nil || category != nil || assignee != nil }

    private var filter: [String: String?] {
        [
            "q": term.trimmed.filled, "sort": sort.rawValue.filled, "status": status,
            "category": category, "assignee": assignee,
        ]
    }

    private var filters: some View {
        PillRow {
            FilterMenu(title: status ?? "Status", isOn: status != nil) {
                Picker("Status", selection: $status) {
                    Text("Svi statusi").tag(String?.none)
                    ForEach(Status.all, id: \.self) { Text($0).tag(Optional($0)) }
                }
            }
            FilterMenu(title: categoryTitle, isOn: category != nil) {
                Picker("Kategorija", selection: $category) {
                    Text("Sve kategorije").tag(String?.none)
                    Text("Bez kategorije").tag(Optional("bez"))
                    ForEach(app.categories) { Text($0.label).tag(Optional($0.value)) }
                }
            }
            FilterMenu(title: assigneeTitle, isOn: assignee != nil) {
                Picker("Dodela", selection: $assignee) {
                    Text("Svi").tag(String?.none)
                    Text("Nedodeljeni").tag(Optional("none"))
                    Text("Dodeljeni").tag(Optional("any"))
                    ForEach(screen.info?.assignees ?? []) { Text($0.name).tag(Optional("\($0.id)")) }
                }
            }
            if isFiltered {
                FilterPill(title: "Poništi", isOn: false) {
                    status = nil
                    category = nil
                    assignee = nil
                    term = ""
                }
            }
        }
    }

    private var categoryTitle: String {
        switch category {
        case nil: "Kategorija"
        case "bez": "Bez kategorije"
        case let value: app.categories.first { $0.value == value }?.label ?? "Kategorija"
        }
    }

    private var assigneeTitle: String {
        switch assignee {
        case nil: "Dodela"
        case "none": "Nedodeljeni"
        case "any": "Dodeljeni"
        case let id: screen.info?.assignees.first { "\($0.id)" == id }?.name ?? "Dodela"
        }
    }

    // MARK: Trake

    private var selected: [Contact] { selection.compactMap { known[$0] }.sorted { $0.id < $1.id } }

    private func stopSelecting() {
        editMode = .inactive
        selection = []
        known = [:]
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        if editMode.isEditing {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Gotovo", systemImage: "checkmark") { withAnimation { stopSelecting() } }
            }
            ToolbarItem(placement: .bottomBar) {
                Button(selection.isEmpty ? "Izaberi sve" : "Izabrano \(selection.count)") {
                    selection = selection.isEmpty ? Set((screen.items ?? []).map(\.id)) : []
                }
                .monospacedDigit()
            }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            ToolbarItem(placement: .bottomBar) {
                Button("Evidentiraj", systemImage: "checkmark.bubble") { sheet = .log(selected.map(\.ref)) }
                    .disabled(selection.isEmpty)
            }
            ToolbarItem(placement: .bottomBar) {
                Menu("Radnje", systemImage: "ellipsis") { bulkActions }.disabled(selection.isEmpty)
            }
        } else {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Još", systemImage: "ellipsis") {
                    if app.isAdmin {
                        Button("Novi kontakt", systemImage: "person.badge.plus") { sheet = .edit(nil) }
                    }
                    Button("Izaberi više", systemImage: "checkmark.circle") {
                        withAnimation { editMode = .active }
                    }
                    Picker("Redosled", systemImage: "arrow.up.arrow.down", selection: $sort) {
                        ForEach(Sort.allCases) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.menu)
                    if app.isAdmin {
                        Section("Alati") {
                            Button("Uvezi iz CSV-a", systemImage: "square.and.arrow.down") { sheet = .importing }
                            Button("Izvezi u CSV", systemImage: "square.and.arrow.up") { sheet = .exporting }
                            Button("Provera mejl domena", systemImage: "checkmark.shield") { sheet = .domains }
                            Button("Obriši po mejl adresama", systemImage: "trash", role: .destructive) {
                                sheet = .deleteByEmail
                            }
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var bulkActions: some View {
        Button("Dodeli pristup", systemImage: "person.badge.plus") { sheet = .assign(selected) }
        Button("Ukloni pristup", systemImage: "person.badge.minus") {
            run { await app.run("unassignContacts", Array(selection)) }
        }
        Button("Promeni status", systemImage: "flag") { sheet = .status(selected) }
        Button("Interesovanje", systemImage: "sparkles") { sheet = .tag(selected) }
        if app.isAdmin {
            Button("Kategorija", systemImage: "tag") { sheet = .category(selected) }
        }
        Button("Dodaj u kampanju", systemImage: "megaphone") { sheet = .campaign(selected) }
        if app.isAdmin {
            Button("Obriši", systemImage: "trash", role: .destructive) { sheet = .delete(selected) }
        }
    }

    private func run(_ action: @escaping () async -> Bool) {
        Task { if await action() { withAnimation { stopSelecting() } } }
    }
}

struct ContactRow: View {
    let contact: Contact
    var showsAssignee = true

    var body: some View {
        NavigationLink(value: Route.contact(contact.id)) {
            HStack(alignment: .top, spacing: 12) {
                Initials(name: contact.name)
                VStack(alignment: .leading, spacing: 4) {
                    Text(contact.name).font(.body.weight(.medium)).lineLimit(1)
                    if let subtitle = contact.subtitle.filled {
                        Text(subtitle).font(.footnote).foregroundStyle(Color.mutedText).lineLimit(1)
                    }
                    FlowLayout {
                        StatusBadge(status: contact.status, pending: contact.emailPending ?? false)
                        CategoryBadge(value: contact.category)
                        TagBadge(value: contact.interestTag)
                        BlockedBadge(reason: contact.emailBlocked)
                    }
                    if showsAssignee, let assignee = contact.assigneeName {
                        HStack(spacing: 4) {
                            Image(systemName: "person.crop.circle.badge.checkmark").accessibilityHidden(true)
                            Text(assignee)
                        }
                            .font(.caption)
                            .foregroundStyle(Color.mutedText)
                    }
                }
            }
        }
        .navigationLinkIndicatorVisibility(.hidden)
    }
}

// MARK: Moji kontakti

/// Kontakti dodeljeni korisniku: prvo oni koje još treba kontaktirati.
struct MyContactsView: View {
    private enum Sort: String, CaseIterable, Identifiable {
        case newest, name, company, status

        var id: String { rawValue }
        var label: String {
            switch self {
            case .newest: "Poslednje dodeljeni"
            case .name: "Po imenu"
            case .company: "Po firmi"
            case .status: "Po statusu"
            }
        }
    }

    @State private var screen = Screen<MyContacts>("moji-kontakti")
    @State private var term = ""
    @State private var sort = Sort.newest
    @State private var showsContacted = false
    @State private var editMode = EditMode.inactive
    @State private var selection = Set<Int>()
    @State private var sheet: ContactSheet?

    var body: some View {
        let groups = groups
        List(selection: $selection) {
            ForEach(groups.waiting) { row($0) }
            if !groups.contacted.isEmpty {
                Button {
                    withAnimation(.snappy) { showsContacted.toggle() }
                } label: {
                    HStack {
                        Text("Već kontaktirani (\(groups.contacted.count))").font(.subheadline.weight(.semibold))
                        Spacer()
                        Image(systemName: "chevron.down")
                            .font(.caption.weight(.bold))
                            .rotationEffect(.degrees(showsContacted ? 180 : 0))
                    }
                    .foregroundStyle(Color.mutedText)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .plainRow()
                .selectionDisabled()
                if showsContacted || !term.trimmed.isEmpty {
                    ForEach(groups.contacted) { row($0) }
                }
            }
        }
        .pageList()
        .environment(\.editMode, $editMode)
        .overlay {
            if screen.value == nil {
                LoadState(error: screen.error) { await screen.load() }
            } else if groups.waiting.isEmpty, groups.contacted.isEmpty {
                EmptyNote(
                    title: "Nema kontakata",
                    symbol: "person.2",
                    text: term.isEmpty ? "Ovde se pojavljuju kontakti koje ti administrator dodeli." : "Promeni pretragu."
                )
            }
        }
        .navigationTitle("Moji kontakti")
        .navigationSubtitle(groups.waiting.isEmpty ? "" : "Za kontaktiranje: \(groups.waiting.count)")
        .searchable(text: $term, prompt: "Ime, firma ili mejl")
        .autocorrectionDisabled()
        .toolbar {
            if editMode.isEditing {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Gotovo", systemImage: "checkmark") { withAnimation { stopSelecting() } }
                }
                ToolbarItem(placement: .bottomBar) {
                    Button("Evidentiraj izabrane (\(selection.count))") {
                        sheet = .log((screen.value?.contacts ?? []).filter { selection.contains($0.id) }.map(\.ref))
                    }
                    .disabled(selection.isEmpty)
                }
            } else {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Još", systemImage: "ellipsis") {
                        Button("Izaberi više", systemImage: "checkmark.circle") {
                            withAnimation { editMode = .active }
                        }
                        Picker("Redosled", systemImage: "arrow.up.arrow.down", selection: $sort) {
                            ForEach(Sort.allCases) { Text($0.label).tag($0) }
                        }
                        .pickerStyle(.menu)
                    }
                }
            }
        }
        .toolbar(editMode.isEditing ? .hidden : .automatic, for: .tabBar)
        .live(screen)
        .contactSheets($sheet) { withAnimation { stopSelecting() } }
    }

    private func stopSelecting() {
        editMode = .inactive
        selection = []
    }

    private func row(_ contact: Contact) -> some View {
        ContactRow(contact: contact, showsAssignee: false)
            .plainRow()
            .tag(contact.id)
            .contactMenu(contact, sheet: $sheet)
    }

    private var groups: (waiting: [Contact], contacted: [Contact]) {
        let term = term.trimmed
        let all = (screen.value?.contacts ?? []).filter {
            term.isEmpty || "\($0.name) \($0.company ?? "") \($0.email ?? "") \($0.city ?? "")".localizedStandardContains(term)
        }
        let sorted = all.sorted { a, b in
            switch sort {
            case .newest: (a.assignedAt ?? .distantPast) > (b.assignedAt ?? .distantPast)
            case .name: a.name.localizedStandardCompare(b.name) == .orderedAscending
            case .company: (a.company ?? "￿").localizedStandardCompare(b.company ?? "￿") == .orderedAscending
            case .status: (a.status ?? "").localizedStandardCompare(b.status ?? "") == .orderedAscending
            }
        }
        return (sorted.filter { !Status.isContacted($0.status) }, sorted.filter { Status.isContacted($0.status) })
    }
}
