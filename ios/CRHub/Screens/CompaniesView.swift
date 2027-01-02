import SwiftUI

/// Firme: tabla partnerstava, spisak i duplikati.
struct CompaniesView: View {
    private enum Mode: String, CaseIterable, Identifiable {
        case board, list, duplicates

        var id: String { rawValue }
        var label: String {
            switch self {
            case .board: "Tabla"
            case .list: "Sve firme"
            case .duplicates: "Duplikati"
            }
        }
    }

    private let app = AppModel.shared

    @State private var mode = Mode.board
    @State private var term = ""

    var body: some View {
        Group {
            switch mode {
            case .board: BoardView(term: term)
            case .list: CompanyList(term: term)
            case .duplicates: DuplicatesView()
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            // Spajanje menja podatke kontakata, pa ga vidi samo administrator
            Picker("Prikaz", selection: $mode) {
                ForEach(Mode.allCases.filter { $0 != .duplicates || app.isAdmin }) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
        .background(Color.page)
        .navigationTitle("Firme")
        .searchable(text: $term, prompt: "Naziv firme")
        .autocorrectionDisabled()
    }
}

// MARK: Tabla

private struct BoardView: View {
    let term: String

    private let app = AppModel.shared

    @State private var screen = Screen<Board>("tabla")
    @State private var stage: Stage?
    @State private var editing: Board.Card?
    @State private var isAdding = false
    @Namespace private var space

    var body: some View {
        let cards = (screen.value?.cards ?? []).filter {
            term.trimmed.isEmpty || "\($0.name) \($0.notes ?? "")".localizedStandardContains(term.trimmed)
        }
        // Otvara se prva faza u kojoj nečega ima
        let current = stage ?? Stage.allCases.first { stage in cards.contains { $0.stage == stage.rawValue } } ?? .potential
        let shown = cards.filter { $0.stage == current.rawValue }

        List {
            PillRow {
                ForEach(Stage.allCases) { item in
                    FilterPill(
                        title: item.label,
                        count: cards.count { $0.stage == item.rawValue },
                        isOn: item == current
                    ) { stage = item }
                }
            }
            .barRow()

            if screen.value != nil {
                if let total = total(shown) {
                    LabeledContent("Ukupna vrednost") { Text(total).fontWeight(.semibold).monospacedDigit() }
                        .font(.subheadline)
                        .plainRow()
                }
                ForEach(shown) { card in row(card, current) }
                if cards.isEmpty, term.isEmpty {
                    VStack(spacing: 14) {
                        EmptyNote(
                            title: "Tabla je prazna", symbol: "rectangle.split.3x1",
                            text: "„Popuni iz statusa” dodaje firme koje ste već kontaktirali, svaku u fazu prema statusu njenih kontakata."
                        )
                        AsyncButton("Popuni iz statusa", systemImage: "wand.and.stars", action: fill).buttonStyle(.action())
                    }
                    .frame(maxWidth: .infinity)
                    .barRow()
                } else if shown.isEmpty {
                    Text("Nema firmi u ovoj fazi.")
                        .font(.subheadline)
                        .foregroundStyle(Color.mutedText)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 40)
                        .barRow()
                }
            }
        }
        .pageList()
        .animation(.snappy, value: current)
        .overlay { if screen.value == nil { LoadState(error: screen.error) { await screen.load() } } }
        .live(screen)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Tabla", systemImage: "ellipsis") {
                    Button("Dodaj firmu", systemImage: "plus") { isAdding = true }
                    Button("Popuni iz statusa", systemImage: "wand.and.stars") { Task { await fill() } }
                }
            }
        }
        .sheet(item: $editing) { card in
            PartnershipForm(companyId: card.companyId, name: card.name, partnership: card.partnership)
        }
        .sheet(isPresented: $isAdding) { AddToBoard() }
    }

    private func row(_ card: Board.Card, _ current: Stage) -> some View {
        NavigationLink(value: Route.company(card.name)) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline) {
                    Text(card.name).font(.body.weight(.medium))
                    Spacer(minLength: 8)
                    if let value = card.value {
                        Text(Format.money(value, card.currency)).font(.subheadline.weight(.semibold)).monospacedDigit()
                    }
                }
                if let notes = card.notes?.filled {
                    Text(notes).font(.subheadline).foregroundStyle(Color.mutedText).lineLimit(2)
                }
                HStack(spacing: 8) {
                    Menu {
                        ForEach(Stage.allCases.filter { $0 != current }) { next in
                            Button(next.label) { move(card, next) }
                        }
                    } label: {
                        Badge(text: current.label, look: .tint(current.tint), symbol: "chevron.up.chevron.down")
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Premesti \(card.name) u drugu fazu")
                    Text("kontakata: \(card.contacts)").font(.caption).foregroundStyle(Color.mutedText)
                }
            }
        }
        .navigationLinkIndicatorVisibility(.hidden)
        .plainRow()
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            if let index = Stage.allCases.firstIndex(of: current), index + 1 < Stage.allCases.count {
                let next = Stage.allCases[index + 1]
                Button(next.label, systemImage: "arrow.right") { move(card, next) }.tint(next.tint.base)
            }
        }
        .swipeActions(edge: .trailing) {
            Button("Izmeni", systemImage: "pencil") { editing = card }.tint(.accentColor)
        }
        .contextMenu {
            Button("Izmeni partnerstvo", systemImage: "pencil") { editing = card }
            Section("Premesti u") {
                ForEach(Stage.allCases.filter { $0 != current }) { next in
                    Button(next.label) { move(card, next) }
                }
            }
        }
    }

    private func total(_ cards: [Board.Card]) -> String? {
        let sums = Dictionary(grouping: cards.filter { $0.value != nil }, by: \.currency)
            .mapValues { $0.reduce(0) { $0 + ($1.value ?? 0) } }
        guard !sums.isEmpty else { return nil }
        return sums.sorted { $0.key < $1.key }.map { Format.money($0.value, $0.key) }.joined(separator: " + ")
    }

    /// Kartica se pomera odmah, a server potvrđuje u pozadini
    private func move(_ card: Board.Card, _ stage: Stage) {
        guard let project = app.session?.project?.id,
              let index = screen.value?.cards.firstIndex(where: { $0.id == card.id })
        else { return }
        withAnimation(.snappy) { screen.value?.cards[index].stage = stage.rawValue }
        Task {
            let isSaved = await app.run("savePartnership", project, card.companyId, ["stage": stage.rawValue])
            if !isSaved { await screen.load() }
        }
    }

    private func fill() async { await app.run("fillBoardFromStatuses") }
}

// MARK: Spisak

private struct CompanyList: View {
    let term: String

    @State private var screen = PagedScreen<CompaniesPage>("firme")

    var body: some View {
        List {
            ForEach(screen.items ?? []) { company in
                NavigationLink(value: Route.company(company.name)) {
                    HStack(spacing: 12) {
                        Initials(name: company.name)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(company.name).font(.body.weight(.medium)).lineLimit(2)
                            Text([company.city, "kontakata: \(company.contacts)"].compactMap { $0?.filled }.joined(separator: " · "))
                                .font(.footnote)
                                .foregroundStyle(Color.mutedText)
                        }
                        Spacer(minLength: 0)
                        VStack(alignment: .trailing, spacing: 4) {
                            if let stage = company.stage { StageBadge(stage: stage) }
                            if let value = company.value {
                                Text(Format.money(value, company.currency ?? "EUR"))
                                    .font(.footnote.weight(.medium)).monospacedDigit()
                            }
                        }
                    }
                }
                .navigationLinkIndicatorVisibility(.hidden)
                .plainRow()
            }
            MoreRow(screen: screen)
        }
        .pageList()
        .overlay {
            if let items = screen.items {
                if items.isEmpty {
                    EmptyNote(
                        title: "Nema firmi", symbol: "building.2",
                        text: term.isEmpty ? "Nastaju same kad na kontakt upišeš naziv firme." : "Promeni pretragu."
                    )
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationSubtitle(screen.info.map { "Firmi: \(Format.number($0.count))" } ?? "")
        .live(screen)
        .task(id: term) {
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            await screen.show(["q": term.trimmed.filled])
        }
    }
}

// MARK: Duplikati

private struct DuplicatesView: View {
    @State private var screen = Screen<Duplicates>("duplikati")
    @State private var limits = (companies: 20, contacts: 20)

    var body: some View {
        Group {
            if let data = screen.value {
                CardScroll {
                    Note(
                        text: "Verovatni duplikati. Proveri pre spajanja: ista imena ne znače uvek istu firmu ili osobu.",
                        symbol: "square.on.square"
                    )
                    section("Firme", data.companies, limits.companies, action: "mergeCompanies") { limits.companies += 20 }
                    section("Kontakti", data.contacts, limits.contacts, action: "mergeContacts") { limits.contacts += 20 }
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .live(screen)
    }

    @ViewBuilder
    private func section(
        _ title: String, _ groups: [[Duplicates.Item]], _ limit: Int, action: String, more: @escaping () -> Void
    ) -> some View {
        Text("\(title) (\(groups.count))").font(.headline).padding(.top, 6)
        if groups.isEmpty { Text("Nema duplikata.").font(.subheadline).foregroundStyle(Color.mutedText) }
        ForEach(groups.prefix(limit), id: \.self) { DuplicateGroup(items: $0, action: action) }
        if groups.count > limit {
            Button("Prikaži još (\(groups.count - limit))", action: more).buttonStyle(.action(.secondary, wide: true))
        }
    }
}

private struct DuplicateGroup: View {
    let items: [Duplicates.Item]
    let action: String

    private let app = AppModel.shared

    @State private var keep: Int
    @State private var excluded = Set<Int>()
    @State private var isConfirming = false

    init(items: [Duplicates.Item], action: String) {
        self.items = items
        self.action = action
        _keep = State(initialValue: items.first?.id ?? 0)
    }

    private var others: [Duplicates.Item] { items.filter { $0.id != keep && !excluded.contains($0.id) } }

    var body: some View {
        let isCompany = action == "mergeCompanies"
        let title = items.first { $0.id == keep }?.title ?? ""
        Card {
            Rows(data: items) { item in
                HStack(alignment: .top, spacing: 12) {
                    Button {
                        withAnimation(.snappy) {
                            if excluded.contains(item.id) { excluded.remove(item.id) } else { excluded.insert(item.id) }
                        }
                    } label: {
                        let isIn = item.id == keep || !excluded.contains(item.id)
                        Image(systemName: isIn ? "checkmark.circle.fill" : "circle")
                            .font(.title3)
                            .foregroundStyle(isIn ? Color.accentColor : .mutedText)
                            .frame(width: 30, height: 30)
                            .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .disabled(item.id == keep)
                    .accessibilityLabel("Uključi u spajanje: \(item.title)")
                    Button {
                        app.push(isCompany ? .company(item.title) : .contact(item.id))
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.title).font(.subheadline.weight(.medium))
                            Text(item.detail).font(.footnote).foregroundStyle(Color.mutedText)
                        }
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    FilterPill(title: "Ostaje", isOn: item.id == keep) { keep = item.id }
                }
            }
            Button("Spoji", systemImage: "arrow.triangle.merge") { isConfirming = true }
                .buttonStyle(.action(.primary, wide: true))
                .disabled(others.isEmpty)
        }
        .confirmationDialog("Spojiti u „\(title)”?", isPresented: $isConfirming, titleVisibility: .visible) {
            Button("Spoji", role: .destructive) { Task { await app.run(action, keep, others.map(\.id)) } }
        } message: {
            Text(isCompany
                ? "Kontakti i partnerstva firmi: \(others.map(\.title).joined(separator: ", ")) prelaze na „\(title)”, a stari nazivi nestaju. Ovo ne može da se vrati."
                : "Istorija, mejlovi, zadaci i dodele prelaze na kontakt koji ostaje, a prazna polja se popunjavaju. Duplikati (\(others.count)) idu u korpu, ali vraćanjem iz korpe istorija se ne razdvaja.")
        }
    }
}

// MARK: Firma

struct CompanyView: View {
    private enum Sheet: String, Identifiable {
        case partnership, edit, merge
        var id: String { rawValue }
    }

    private let app = AppModel.shared

    @State private var screen: Screen<CompanyDetail>
    @State private var sheet: Sheet?
    @State private var contactSheet: ContactSheet?
    @State private var showsAudit = false

    init(name: String) {
        _screen = State(initialValue: Screen("firma", ["naziv": name]))
    }

    var body: some View {
        Group {
            if let data = screen.value {
                content(data)
            } else {
                LoadState(error: screen.error) { await screen.load() }.background(Color.page)
            }
        }
        .navigationTitle(screen.value?.company.name ?? "Firma")
        .live(screen)
        .contactSheets($contactSheet)
        .sheet(item: $sheet) { item in
            if let data = screen.value {
                switch item {
                case .partnership:
                    PartnershipForm(companyId: data.company.id, name: data.company.name, partnership: data.partnership, suggested: data.suggested)
                case .edit:
                    CompanyForm(company: data.company) { name in Task { await screen.show(["naziv": name]) } }
                case .merge:
                    MergeCompany(company: data.company)
                }
            }
        }
    }

    private func content(_ data: CompanyDetail) -> some View {
        CardScroll {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 14) {
                    Initials(name: data.company.name, size: 56)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(data.company.name).font(.title2.weight(.semibold))
                        Text([data.company.city, "kontaktirano \(data.contacted) od \(data.contacts.count)"].compactMap { $0?.filled }.joined(separator: " · "))
                            .font(.subheadline).foregroundStyle(Color.mutedText)
                    }
                }
                if let website = data.company.website?.filled, let url = URL(string: website) {
                    Link(destination: url) { Label(url.host() ?? website, systemImage: "safari") }.font(.subheadline)
                }
                HStack(spacing: 10) {
                    if let partnership = data.partnership {
                        StageBadge(stage: partnership.stage)
                        if let value = partnership.value {
                            Text(Format.money(value, partnership.currency)).font(.headline).monospacedDigit()
                        }
                    } else {
                        Text("Nije na tabli partnerstava"
                            + (data.suggested.flatMap(Stage.init).map { ". Po statusu kontakata: \($0.label)" } ?? ""))
                            .font(.subheadline).foregroundStyle(Color.mutedText)
                    }
                }
                Button(data.partnership == nil ? "Dodaj na tablu" : "Izmeni partnerstvo", systemImage: "hand.thumbsup") {
                    sheet = .partnership
                }
                .buttonStyle(.action(data.partnership == nil ? .primary : .outline))
            }
            .padding(.vertical, 4)

            if let notes = data.partnership?.notes?.filled {
                Card(title: "Partnerstvo", symbol: "note.text") { Text(notes).font(.subheadline).textSelection(.enabled) }
            }
            if let notes = data.company.notes?.filled {
                Card(title: "O firmi", symbol: "building.2") { Text(notes).font(.subheadline).textSelection(.enabled) }
            }

            Card(title: "Kontakti (\(data.contacts.count))", symbol: "person.2") {
                if data.contacts.isEmpty {
                    Text("Firma nema nijedan kontakt.").font(.subheadline).foregroundStyle(Color.mutedText)
                }
                Rows(data: data.contacts) { member($0, company: data.company.name) }
            }

            if !data.audit.isEmpty {
                Card {
                    DisclosureGroup(isExpanded: $showsAudit) {
                        Rows(data: data.audit) { AuditRow(entry: $0) }.padding(.top, 12)
                    } label: {
                        Label("Istorija izmena", systemImage: "clock.arrow.circlepath").font(.headline).foregroundStyle(.primary)
                    }
                }
            }
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Radnje", systemImage: "ellipsis") {
                    Button("Izmeni firmu", systemImage: "pencil") { sheet = .edit }
                    if app.isAdmin { Button("Spoji drugu firmu u ovu", systemImage: "arrow.triangle.merge") { sheet = .merge } }
                }
            }
        }
    }

    private func member(_ contact: CompanyDetail.Member, company: String) -> some View {
        let ref = ContactRef(id: contact.id, name: contact.name, company: company, email: contact.email)
        return VStack(alignment: .leading, spacing: 8) {
            Button { app.push(.contact(contact.id)) } label: {
                HStack(alignment: .top, spacing: 12) {
                    Initials(name: contact.name, size: 36)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(contact.name).font(.subheadline.weight(.medium))
                        if let detail = [contact.jobTitle, contact.city].compactMap({ $0?.filled }).joined(separator: " · ").filled {
                            Text(detail).font(.footnote).foregroundStyle(Color.mutedText)
                        }
                        FlowLayout {
                            StatusBadge(status: contact.status, pending: contact.emailPending)
                            TagBadge(value: contact.interestTag)
                            BlockedBadge(reason: contact.emailBlocked)
                        }
                        Text((contact.interactionCount > 0
                            ? "Kontaktiran \(Format.count(contact.interactionCount, "put", "puta", "puta"))" : "Nije kontaktiran")
                            + (contact.assigneeName.map { " · Dodeljen: \($0)" } ?? ""))
                            .font(.caption).foregroundStyle(Color.mutedText)
                    }
                    .multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            HStack(spacing: 8) {
                if contact.email?.filled != nil {
                    Button("Mejl", systemImage: "envelope") { contactSheet = .compose(ref) }.buttonStyle(.action(.outline))
                }
                if let url = Format.phoneURL(contact.mobilePhone?.filled ?? contact.phone) {
                    Link(destination: url) { Label("Pozovi", systemImage: "phone") }.buttonStyle(.action(.outline))
                }
                Button("Evidentiraj") { contactSheet = .log([ref]) }.buttonStyle(.action(.outline))
            }
        }
    }
}

// MARK: Obrasci

struct PartnershipForm: View {
    let companyId: Int
    let name: String
    let partnership: Partnership?

    private let app = AppModel.shared

    @State private var stage: Stage
    @State private var value: String
    @State private var currency: String
    @State private var notes: String
    @State private var isRemoving = false
    @Environment(\.dismiss) private var dismiss

    init(companyId: Int, name: String, partnership: Partnership?, suggested: String? = nil) {
        self.companyId = companyId
        self.name = name
        self.partnership = partnership
        _stage = State(initialValue: (partnership?.stage ?? suggested).flatMap(Stage.init) ?? .potential)
        _value = State(initialValue: partnership?.value.map(Self.text) ?? "")
        _currency = State(initialValue: partnership?.currency ?? "EUR")
        _notes = State(initialValue: partnership?.notes ?? "")
    }

    var body: some View {
        let amount = Self.parse(value)
        FormSheet(title: name, isDisabled: amount == .invalid) {
            guard let project = app.session?.project?.id else { return false }
            let number: Double? = if case .value(let number) = amount { number } else { nil }
            return await app.run("savePartnership", project, companyId, object([
                "stage": stage.rawValue, "value": number, "currency": currency, "notes": notes,
            ]))
        } content: {
            Section {
                Picker("Faza", selection: $stage) { ForEach(Stage.allCases) { Text($0.label).tag($0) } }
                HStack {
                    TextField("Vrednost (nije obavezno)", text: $value).keyboardType(.decimalPad)
                    Picker("Valuta", selection: $currency) {
                        Text("EUR").tag("EUR")
                        Text("RSD").tag("RSD")
                    }
                    .labelsHidden()
                }
            } footer: {
                if amount == .invalid {
                    Text("Upiši samo broj, na primer 1500 ili 1.500,50.").foregroundStyle(Color.danger)
                }
            }
            Section("Beleška") {
                TextField("Šta je dogovoreno, sledeći korak…", text: $notes, axis: .vertical).lineLimit(3...10)
            }
            if partnership != nil {
                Section { Button("Skini sa table", role: .destructive) { isRemoving = true } }
            }
        }
        .confirmationDialog("Skinuti firmu sa table?", isPresented: $isRemoving, titleVisibility: .visible) {
            Button("Skini", role: .destructive) {
                Task {
                    guard let project = app.session?.project?.id else { return }
                    if await app.run("removePartnership", project, companyId) { dismiss() }
                }
            }
        } message: {
            Text("Faza, vrednost i beleška partnerstva se brišu. Firma i kontakti ostaju.")
        }
    }

    enum Amount: Equatable { case empty, invalid, value(Double) }

    private static func text(_ value: Double) -> String {
        let cents = Int((value * 100).rounded())
        return cents % 100 == 0 ? "\(cents / 100)" : "\(cents / 100),\(String(format: "%02d", cents % 100))"
    }

    /// „1500”, „1.500” i „1.500,50” su isti broj kao na sajtu (lib/companies)
    static func parse(_ text: String) -> Amount {
        let text = text.replacingOccurrences(of: " ", with: "")
        if text.isEmpty { return .empty }
        let pattern = /^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$|^\d+\.\d{1,2}$/
        guard text.wholeMatch(of: pattern) != nil else { return .invalid }
        let isDecimalPoint = text.wholeMatch(of: /\d+\.\d{1,2}/) != nil
        let plain = isDecimalPoint ? text : text.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: ",", with: ".")
        return Double(plain).map(Amount.value) ?? .invalid
    }
}

private struct CompanyForm: View {
    let company: CompanyDetail.Company
    let renamed: (String) -> Void

    private let app = AppModel.shared

    @State private var name: String
    @State private var website: String
    @State private var city: String
    @State private var notes: String

    init(company: CompanyDetail.Company, renamed: @escaping (String) -> Void) {
        self.company = company
        self.renamed = renamed
        _name = State(initialValue: company.name)
        _website = State(initialValue: company.website ?? "")
        _city = State(initialValue: company.city ?? "")
        _notes = State(initialValue: company.notes ?? "")
    }

    var body: some View {
        FormSheet(title: "Izmeni firmu", isDisabled: name.trimmed.isEmpty) {
            struct Saved: Decodable { let message: String?; let name: String? }
            do {
                let saved = try await API.call(
                    Saved.self, "updateCompany", company.id,
                    ["name": name, "website": website, "city": city, "notes": notes]
                )
                if let name = saved.name, name != company.name { renamed(name) }
                app.finished(saved.message)
                return true
            } catch {
                Toast.show(error.localizedDescription, .error)
                return false
            }
        } content: {
            Section {
                TextField("Naziv", text: $name).disabled(!app.isAdmin)
            } header: {
                Text("Naziv")
            } footer: {
                Text(app.isAdmin ? "Novi naziv se upisuje i na sve kontakte ove firme." : "Naziv firme menja administrator.")
            }
            Section {
                TextField("Sajt (www.firma.rs)", text: $website)
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Grad", text: $city)
            }
            Section("Beleška o firmi") {
                TextField("Beleška", text: $notes, axis: .vertical).lineLimit(4...12)
            }
        }
    }
}

private struct FoundCompany: Decodable, Identifiable, Hashable {
    let id: Int
    let name: String
    let detail: String
    let onBoard: Bool
}

private struct CompanySearch: View {
    var exclude: Int?
    let pick: (FoundCompany) -> Void

    @State private var term = ""
    @State private var found: [FoundCompany] = []

    var body: some View {
        Section {
            TextField("Naziv firme", text: $term).autocorrectionDisabled()
            ForEach(found.filter { $0.id != exclude }) { item in
                Button { pick(item) } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.name)
                            Text(item.detail).font(.footnote).foregroundStyle(Color.mutedText)
                        }
                        Spacer()
                        if item.onBoard { Badge(text: "Na tabli", look: .outline) }
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        }
        .task(id: term) {
            guard term.trimmed.count >= 2 else { return found = [] }
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            let fresh = try? await API.call([FoundCompany].self, "searchCompanies", term.trimmed)
            if !Task.isCancelled, let fresh { found = fresh }
        }
    }
}

private struct AddToBoard: View {
    @State private var picked: FoundCompany?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            PageForm { CompanySearch { picked = $0 } }
                .navigationTitle("Dodaj firmu na tablu")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { CloseButton() }
        }
        .sheet(item: $picked, onDismiss: { dismiss() }) { company in
            PartnershipForm(companyId: company.id, name: company.name, partnership: nil)
        }
    }
}

/// Za firme koje Duplikati ne prepoznaju („NIS” i „Naftna industrija”)
private struct MergeCompany: View {
    let company: CompanyDetail.Company

    @State private var other: FoundCompany?

    var body: some View {
        FormSheet(title: "Spoji drugu firmu u ovu", confirm: "Spoji", isDisabled: other == nil) {
            guard let other else { return false }
            return await AppModel.shared.run("mergeCompanies", company.id, [other.id])
        } content: {
            if let other {
                Section {
                    Text("Firma **\(other.name)** (\(other.detail)) nestaje, a njeni kontakti dobijaju naziv **\(company.name)**. Ovo ne može da se vrati.")
                    Button("Izaberi drugu") { self.other = nil }
                }
            } else {
                Section { Text("Ostaje naziv „\(company.name)”. Kontakti i partnerstva druge firme prelaze na nju. Koja firma je duplikat?") }
                CompanySearch(exclude: company.id) { other = $0 }
            }
        }
    }
}
