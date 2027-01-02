import SwiftUI

// MARK: Korisnici

struct UsersView: View {
    private let app = AppModel.shared

    @State private var screen = Screen<UsersData>("korisnici")
    @State private var isAdding = false
    @State private var deleting: UsersData.User?

    var body: some View {
        List {
            ForEach(screen.value?.users ?? []) { user in
                let isSelf = user.id == app.me?.id
                HStack(spacing: 12) {
                    Initials(name: user.name)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(user.name).font(.body.weight(.medium)).lineLimit(1)
                        Text(user.email ?? "—").font(.footnote).foregroundStyle(Color.mutedText).lineLimit(1)
                        Text("Dodat \(Format.date(user.createdAt))").font(.caption).foregroundStyle(Color.mutedText)
                    }
                    Spacer(minLength: 6)
                    if isSelf {
                        RoleBadge(role: user.role)
                    } else {
                        Menu {
                            Picker("Uloga", selection: role(user)) {
                                Text("Na čekanju").tag(Role?.none)
                                ForEach(Role.allCases, id: \.self) { Text($0.label).tag(Optional($0)) }
                            }
                        } label: {
                            HStack(spacing: 4) {
                                RoleBadge(role: user.role)
                                Image(systemName: "chevron.up.chevron.down").font(.caption2).foregroundStyle(Color.mutedText)
                            }
                        }
                        .accessibilityLabel("Uloga: \(user.name)")
                    }
                }
                .plainRow()
                .swipeActions {
                    if !isSelf { Button("Obriši", systemImage: "trash", role: .destructive) { deleting = user } }
                }
                .contextMenu {
                    if !isSelf { Button("Obriši korisnika", systemImage: "trash", role: .destructive) { deleting = user } }
                }
            }
        }
        .pageList()
        .overlay { if screen.value == nil { LoadState(error: screen.error) { await screen.load() } } }
        .navigationTitle("Korisnici")
        .live(screen)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Dodaj korisnika", systemImage: "plus") { isAdding = true }
            }
        }
        .sheet(isPresented: $isAdding) { AddUserForm() }
        .confirmationDialog(
            "Obrisati korisnika \(deleting?.email ?? "")?",
            isPresented: Binding { deleting != nil } set: { if !$0 { deleting = nil } }, titleVisibility: .visible, presenting: deleting
        ) { user in
            Button("Obriši", role: .destructive) { Task { await app.run("deleteUser", user.id) } }
        } message: { _ in
            Text("Dodele ovog korisnika biće uklonjene.")
        }
    }

    private func role(_ user: UsersData.User) -> Binding<Role?> {
        Binding { user.role } set: { role in
            guard role != user.role else { return }
            Task { await app.run("updateUserRole", user.id, role?.rawValue) }
        }
    }
}

private struct AddUserForm: View {
    @State private var email = ""
    @State private var role = Role.user

    var body: some View {
        FormSheet(title: "Dodaj korisnika", confirm: "Dodaj", isDisabled: !email.contains("@")) {
            await AppModel.shared.run("addUser", email.trimmed, role.rawValue)
        } content: {
            Section {
                TextField(String("ime@gmail.com"), text: $email)
                    .keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                Picker("Uloga", selection: $role) { ForEach(Role.allCases, id: \.self) { Text($0.label).tag($0) } }
            } footer: {
                Text("Kada se osoba prvi put prijavi Google nalogom sa ovim emailom, odmah dobija izabranu ulogu.")
            }
        }
        .presentationDetents([.medium])
    }
}

// MARK: Projekti

struct ProjectsView: View {
    private let app = AppModel.shared

    @State private var screen = Screen<ProjectsData>("projekti")
    @State private var isAdding = false
    @State private var renaming: ProjectsData.Item?
    @State private var deleting: ProjectsData.Item?
    @State private var name = ""

    var body: some View {
        Group {
            if let projects = screen.value?.projects {
                CardScroll {
                    Text("Kontakti su zajednički za sve projekte, a dodele, statusi, istorija kontaktiranja, mejlovi i mejl šabloni pripadaju po jednom projektu. Novi projekat kreće od nule. Više projekata sme da teče uporedo; arhivira se samo onaj koji je završen.")
                        .font(.footnote).foregroundStyle(Color.mutedText)
                    ForEach(projects) { card($0) }
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationTitle("Projekti")
        .live(screen)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Dodaj projekat", systemImage: "plus") {
                    name = ""
                    isAdding = true
                }
            }
        }
        .alert("Novi projekat", isPresented: $isAdding) {
            TextField("npr. GreenTour", text: $name)
            Button("Dodaj") { change("createProject", name.trimmed) }.disabled(name.trimmed.isEmpty)
            Button("Odustani", role: .cancel) {}
        }
        .alert("Preimenuj projekat", isPresented: Binding { renaming != nil } set: { if !$0 { renaming = nil } }, presenting: renaming) { project in
            TextField("Naziv", text: $name)
            Button("Sačuvaj") { change("renameProject", project.id, name.trimmed) }.disabled(name.trimmed.isEmpty)
            Button("Odustani", role: .cancel) {}
        } message: { _ in
            Text("Menja se samo naziv; svi upisani podaci ostaju na projektu.")
        }
        .confirmationDialog(
            "Obrisati projekat \(deleting?.name ?? "")?",
            isPresented: Binding { deleting != nil } set: { if !$0 { deleting = nil } }, titleVisibility: .visible, presenting: deleting
        ) { project in
            Button("Obriši", role: .destructive) { change("deleteProject", project.id) }
        }
    }

    private func card(_ project: ProjectsData.Item) -> some View {
        let isActive = project.id == app.session?.project?.id
        return Card {
            HStack(spacing: 8) {
                Text(project.name).font(.headline)
                if isActive { Badge(text: "Aktivan", look: .primary) }
                if project.archived { Badge(text: "Arhiviran", look: .outline) }
                Spacer(minLength: 0)
                Menu {
                    Button("Preimenuj", systemImage: "pencil") {
                        name = project.name
                        renaming = project
                    }
                    Button(project.archived ? "Vrati u rad" : "Arhiviraj", systemImage: project.archived ? "tray.and.arrow.up" : "archivebox") {
                        change("setProjectArchived", project.id, !project.archived)
                    }
                    // Projekat sa upisanim radom se ne briše — arhivira se
                    if project.isEmpty { Button("Obriši", systemImage: "trash", role: .destructive) { deleting = project } }
                } label: {
                    Image(systemName: "ellipsis").frame(width: 40, height: 32).contentShape(.rect)
                }
                .accessibilityLabel("Radnje za \(project.name)")
            }
            Text("Dodela: \(project.assignments) · Kontaktiranja: \(project.interactions) · Mejlova: \(project.emails)")
                .font(.footnote).foregroundStyle(Color.mutedText)
            if !isActive, !project.archived {
                AsyncButton("Pređi na projekat", systemImage: "arrow.right") {
                    await app.switchProject(Project(id: project.id, slug: project.slug, name: project.name, archived: project.archived))
                }
                .buttonStyle(.action(.outline))
            }
        }
    }

    /// Naziv i spisak projekata stoje i u biraču, pa se osvežava i on
    private func change(_ action: String, _ args: Any?...) {
        Task {
            do {
                struct Done: Decodable { let message: String? }
                let data = try await API.call(action, args)
                await app.refreshSession()
                app.finished(try? API.decoder.decode(Done.self, from: data).message)
            } catch {
                Toast.show(error.localizedDescription, .error)
            }
        }
    }
}

// MARK: Kategorije i oznake

struct LabelsView: View {
    enum Kind {
        case categories, tags

        /// Server akcija koja vraća postojeću stavku ili pravi novu
        var ensure: String { self == .tags ? "ensureInterestTag" : "ensureCategory" }
        var screen: String { self == .tags ? "oznake" : "kategorije" }
        var noun: String { self == .tags ? "InterestTag" : "Category" }
        var title: String { self == .tags ? "Oznake" : "Kategorije" }
        var new: String { self == .tags ? "Nova oznaka" : "Nova kategorija" }
        var edit: String { self == .tags ? "Izmeni oznaku" : "Izmeni kategoriju" }
        var example: String { self == .tags ? "npr. Traži ponudu na jesen" : "npr. Medijski" }
        var empty: String { self == .tags ? "Još nema nijedne oznake" : "Još nema nijedne kategorije" }
        var delete: String { self == .tags ? "Obrisati oznaku" : "Obrisati kategoriju" }
        var without: String { self == .tags ? "bez oznake" : "bez kategorije" }
        var unused: String { self == .tags ? "Nijedan kontakt nema ovu oznaku." : "Nijedan kontakt nije u ovoj kategoriji." }
    }

    fileprivate struct Editing: Identifiable {
        let item: LabelsData.Item?
        var id: String { item?.value ?? "" }
    }

    let kind: Kind
    private let app = AppModel.shared

    @State private var screen: Screen<LabelsData>
    /// Redosled posle prevlačenja, dok ga server ne potvrdi
    @State private var order: [LabelsData.Item]?
    @State private var editMode = EditMode.inactive
    @State private var editing: Editing?
    @State private var deleting: LabelsData.Item?

    init(kind: Kind) {
        self.kind = kind
        _screen = State(initialValue: Screen(kind.screen))
    }

    var body: some View {
        let items = order ?? screen.value?.items ?? []
        let isEditable = screen.value?.editable ?? false
        List {
            if screen.value?.editable == false {
                Note(text: "Spisak trenutno ne može da se menja jer baza nije spremna.", tint: .amber, symbol: "exclamationmark.triangle").plainRow()
            }
            ForEach(items) { item in
                Button { editing = Editing(item: item) } label: {
                    HStack {
                        LabelBadge(option: LabelOption(value: item.value, label: item.label, color: item.color))
                        Spacer()
                        Text(Format.count(item.count, "kontakt", "kontakta", "kontakata")).font(.footnote).monospacedDigit().foregroundStyle(Color.mutedText)
                    }
                    .frame(minHeight: 30)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .disabled(!isEditable)
                .plainRow()
                .swipeActions {
                    if isEditable { Button("Obriši", systemImage: "trash", role: .destructive) { deleting = item } }
                }
            }
            .onMove { if isEditable { move($0, $1, items) } }
        }
        .pageList()
        .environment(\.editMode, $editMode)
        .overlay {
            if screen.value == nil {
                LoadState(error: screen.error) { await screen.load() }
            } else if items.isEmpty {
                EmptyNote(title: kind.empty, symbol: "tag", text: "Dodaj prvu dugmetom +.")
            }
        }
        .navigationTitle(kind.title)
        .live(screen)
        .toolbar {
            if isEditable {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(editMode.isEditing ? "Gotovo" : "Promeni redosled", systemImage: editMode.isEditing ? "checkmark" : "arrow.up.arrow.down") {
                        withAnimation { editMode = editMode.isEditing ? .inactive : .active }
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button(kind.new, systemImage: "plus") { editing = Editing(item: nil) }
                }
            }
        }
        .sheet(item: $editing) { LabelForm(kind: kind, item: $0.item, used: Set(items.map(\.color)), change: change) }
        .confirmationDialog(
            "\(kind.delete) „\(deleting?.label ?? "")”?",
            isPresented: Binding { deleting != nil } set: { if !$0 { deleting = nil } }, titleVisibility: .visible, presenting: deleting
        ) { item in
            Button("Obriši", role: .destructive) { Task { _ = await change("delete", [item.value]) } }
        } message: { item in
            Text(item.count > 0
                ? "\(Format.count(item.count, "kontakt ostaje", "kontakta ostaju", "kontakata ostaje")) \(kind.without). Sami kontakti se ne brišu."
                : kind.unused)
        }
    }

    private func change(_ verb: String, _ args: [Any?]) async -> Bool {
        struct Done: Decodable { let message: String? }
        do {
            let data = try await API.call("\(verb)\(kind.noun)", args)
            await app.refreshSession()
            app.finished(try? API.decoder.decode(Done.self, from: data).message)
            return true
        } catch {
            Toast.show(error.localizedDescription, .error)
            return false
        }
    }

    /// Server pomera za po jedno mesto
    private func move(_ source: IndexSet, _ target: Int, _ items: [LabelsData.Item]) {
        guard order == nil, let from = source.first else { return }
        let steps = (target > from ? target - 1 : target) - from
        guard steps != 0 else { return }
        var moved = items
        moved.move(fromOffsets: source, toOffset: target)
        order = moved
        Task {
            do {
                for _ in 0..<abs(steps) { _ = try await API.call("move\(kind.noun)", [items[from].value, steps > 0 ? 1 : -1]) }
            } catch {
                Toast.show(error.localizedDescription, .error)
            }
            await app.refreshSession()
            await screen.load()
            order = nil
        }
    }
}

private struct LabelForm: View {
    private static let colors: [(Tint, String)] = [
        (.violet, "Ljubičasta"), (.teal, "Tirkizna"), (.orange, "Narandžasta"), (.pink, "Roze"), (.indigo, "Indigo"),
        (.lime, "Limeta"), (.cyan, "Svetloplava"), (.rose, "Crvenkasta"), (.yellow, "Žuta"), (.slate, "Siva"),
    ]

    let kind: LabelsView.Kind
    let item: LabelsData.Item?
    let change: (String, [Any?]) async -> Bool

    @State private var label: String
    @State private var color: String

    init(kind: LabelsView.Kind, item: LabelsData.Item?, used: Set<String>, change: @escaping (String, [Any?]) async -> Bool) {
        self.kind = kind
        self.item = item
        self.change = change
        _label = State(initialValue: item?.label ?? "")
        // Prva boja koju još nijedna stavka ne koristi
        _color = State(initialValue: item?.color ?? Self.colors.first { !used.contains($0.0.rawValue) }?.0.rawValue ?? "slate")
    }

    var body: some View {
        FormSheet(title: item == nil ? kind.new : kind.edit, confirm: item == nil ? "Dodaj" : "Sačuvaj", isDisabled: label.trimmed.isEmpty || label.count > 40) {
            if let item { await change("update", [item.value, label.trimmed, color]) } else { await change("create", [label.trimmed, color]) }
        } content: {
            Section("Naziv") { TextField(kind.example, text: $label) }
            Section("Boja") {
                FlowLayout(spacing: 10) {
                    ForEach(Self.colors, id: \.1) { tint, name in
                        Button { color = tint.rawValue } label: {
                            Badge(text: name, look: .tint(tint))
                                .padding(4)
                                .overlay { if color == tint.rawValue { Capsule().strokeBorder(Color.accentColor, lineWidth: 2) } }
                                .frame(minHeight: 36)
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(color == tint.rawValue ? .isSelected : [])
                    }
                }
                .padding(.vertical, 4)
            }
        }
        .presentationDetents([.medium, .large])
    }
}

// MARK: Istorija izmena

struct HistoryView: View {
    @State private var screen = PagedScreen<AuditPage>("istorija")
    @State private var filter = ""

    var body: some View {
        List {
            if let filters = screen.info?.filters {
                PillRow {
                    ForEach(filters, id: \.self) { item in
                        FilterPill(title: item.label, isOn: filter == item.value) { filter = item.value }
                    }
                }
                .barRow()
            }
            ForEach(screen.items ?? []) { AuditRow(entry: $0, showsSubject: true).plainRow() }
            MoreRow(screen: screen)
        }
        .pageList()
        .overlay {
            if let items = screen.items {
                if items.isEmpty { EmptyNote(title: "Nema izmena", symbol: "clock.arrow.circlepath", text: "Ovde se vidi ko je šta promenio i kada, na svim projektima.") }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationTitle("Istorija izmena")
        .live(screen)
        .task(id: filter) { await screen.show(["vrsta": filter.filled]) }
    }
}

// MARK: Korpa

struct TrashView: View {
    private let app = AppModel.shared

    @State private var screen = PagedScreen<TrashPage>("korpa")
    @State private var editMode = EditMode.inactive
    @State private var selection = Set<Int>()
    @State private var purging: [Int] = []

    var body: some View {
        List(selection: $selection) {
            if !(screen.items?.isEmpty ?? true) {
                Text("Obrisani kontakti čekaju ovde dok ih ne vratiš ili trajno obrišeš. Ništa se ne briše samo od sebe.")
                    .font(.footnote).foregroundStyle(Color.mutedText).plainRow().selectionDisabled()
            }
            ForEach(screen.items ?? []) { row($0).plainRow().tag($0.id) }
            MoreRow(screen: screen).selectionDisabled()
        }
        .pageList()
        .environment(\.editMode, $editMode)
        .overlay {
            if let items = screen.items {
                if items.isEmpty { EmptyNote(title: "Korpa je prazna", symbol: "trash", text: "Obrisani kontakti čekaju ovde dok ih ne vratiš ili trajno obrišeš.") }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationTitle("Korpa")
        .live(screen)
        .toolbar(editMode.isEditing ? .hidden : .automatic, for: .tabBar)
        .toolbar {
            if editMode.isEditing {
                ToolbarItem(placement: .topBarTrailing) { Button("Gotovo", systemImage: "checkmark", action: stop) }
                ToolbarItem(placement: .bottomBar) {
                    Button(selection.isEmpty ? "Izaberi sve" : "Izabrano \(selection.count)") {
                        selection = selection.isEmpty ? Set((screen.items ?? []).map(\.id)) : []
                    }
                }
                ToolbarSpacer(.flexible, placement: .bottomBar)
                ToolbarItem(placement: .bottomBar) {
                    Button("Vrati", systemImage: "arrow.uturn.backward") { restore(Array(selection)) }.disabled(selection.isEmpty)
                }
                ToolbarItem(placement: .bottomBar) {
                    Button("Obriši trajno", systemImage: "trash", role: .destructive) { purging = Array(selection) }.disabled(selection.isEmpty)
                }
            } else if !(screen.items?.isEmpty ?? true) {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Izaberi više", systemImage: "checkmark.circle") { withAnimation { editMode = .active } }
                }
            }
        }
        .confirmationDialog(
            "Trajno obrisati \(Format.count(purging.count, "kontakt", "kontakta", "kontakata"))?",
            isPresented: Binding { !purging.isEmpty } set: { if !$0 { purging = [] } }, titleVisibility: .visible
        ) {
            Button("Obriši trajno", role: .destructive) { [purging] in
                Task { if await app.run("purgeDeletedContacts", purging) { stop() } }
            }
        } message: {
            Text("Brišu se i njihova istorija kontaktiranja, mejlovi, zadaci i statusi na svim projektima. Ovo ne može da se vrati.")
        }
    }

    private func row(_ contact: TrashPage.Item) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(contact.name).font(.body.weight(.medium))
            if let detail = contact.detail?.filled { Text(detail).font(.footnote).foregroundStyle(Color.mutedText).lineLimit(1) }
            Text(["Obrisan \(Format.dateTime(contact.deletedAt))", contact.deletedBy?.filled].compactMap { $0 }.joined(separator: " · "))
                .font(.caption).foregroundStyle(Color.mutedText)
            if contact.duplicateId != nil {
                Label("Isti mejl već ima drugi kontakt. Ako vratiš i ovaj, biće duplikat.", systemImage: "exclamationmark.triangle")
                    .font(.caption).foregroundStyle(Tint.amber.text)
            }
        }
        .contentShape(.rect)
        .onTapGesture { if !editMode.isEditing { app.push(.contact(contact.id)) } }
        .swipeActions(edge: .leading) {
            Button("Vrati", systemImage: "arrow.uturn.backward") { restore([contact.id]) }.tint(.green)
        }
        .swipeActions(edge: .trailing) {
            Button("Obriši trajno", systemImage: "trash", role: .destructive) { purging = [contact.id] }
        }
        .contextMenu {
            Button("Vrati iz korpe", systemImage: "arrow.uturn.backward") { restore([contact.id]) }
            if let duplicate = contact.duplicateId {
                Button("Otvori drugi kontakt", systemImage: "person.2") { app.push(.contact(duplicate)) }
            }
            Button("Obriši trajno", systemImage: "trash", role: .destructive) { purging = [contact.id] }
        }
    }

    private func stop() {
        withAnimation {
            editMode = .inactive
            selection = []
        }
    }

    private func restore(_ ids: [Int]) {
        Task { if await app.run("restoreDeletedContacts", ids) { stop() } }
    }
}
