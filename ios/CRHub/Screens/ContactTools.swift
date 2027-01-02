import SwiftUI
import UniformTypeIdentifiers

struct Progress: Equatable {
    var done: Int
    var total: Int
}

private struct ProgressRow: View {
    let title: String
    let progress: Progress

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(title)
                Spacer()
                if progress.total > 0 {
                    Text("\(progress.done) / \(progress.total)").monospacedDigit().foregroundStyle(Color.mutedText)
                }
            }
            .font(.subheadline)
            ProgressView(value: progress.total > 0 ? Double(progress.done) / Double(progress.total) : nil)
                .animation(.snappy, value: progress)
        }
        .padding(.vertical, 4)
    }
}

private func chunks<T>(_ items: [T], _ size: Int) -> [[T]] {
    stride(from: 0, to: items.count, by: size).map { Array(items[$0..<min($0 + size, items.count)]) }
}

// MARK: Uvoz CSV-a

/// Uvoz kontakata ili leadova kampanje. Koja kolona je šta pogađa server, a
/// ovde se proveri i ispravi.
struct ImportView: View {
    enum Target: Hashable {
        case contacts
        case campaign(Int)
    }

    private struct Guess: Decodable {
        struct Option: Decodable, Hashable { let key: String; let label: String }
        let targets: [String]
        let fields: [Option]
    }

    private struct Result: Decodable {
        let created: Int
        let skipped: Int
        let invalid: Int
        let updated: Int?
        let added: Int?
        let unknownCategories: [String]?
    }

    let target: Target

    private let app = AppModel.shared

    @State private var isPicking = false
    @State private var fileName: String?
    @State private var rows: [[String]] = []
    @State private var hasHeader = true
    @State private var guess: Guess?
    @State private var targets: [String] = []
    @State private var category: String?
    @State private var fillsEmpty = false
    @State private var progress: Progress?
    @Environment(\.dismiss) private var dismiss

    private var isContacts: Bool { target == .contacts }
    private var limit: Int { isContacts ? 10_000 : 5_000 }
    private var data: [[String]] { hasHeader ? Array(rows.dropFirst()) : rows }

    var body: some View {
        NavigationStack {
            PageForm {
                Section {
                    Button(fileName ?? "Izaberi CSV fajl", systemImage: "doc.badge.arrow.up") { isPicking = true }
                    if !rows.isEmpty { Toggle("Prvi red su nazivi kolona", isOn: $hasHeader) }
                } footer: {
                    Text(isContacts
                        ? "Postojeći kontakti se prepoznaju po mejlu. Najviše \(Format.number(limit)) redova."
                        : "Postojeći kontakti se prepoznaju po mejlu, a novi se prave u CRM-u. Dodatne kolone postaju polja za personalizaciju.")
                }

                if let guess {
                    Section("Kolone") {
                        ForEach(targets.indices, id: \.self) { index in column(index, guess.fields) }
                    }
                    if isContacts {
                        Section {
                            Picker("Kategorija za sve", selection: $category) {
                                Text("Iz fajla ili bez").tag(String?.none)
                                ForEach(app.categories) { Text($0.label).tag(Optional($0.value)) }
                            }
                            Toggle("Dopuni prazna polja postojećih", isOn: $fillsEmpty)
                        }
                    }
                    Section {
                        Text("Redova za uvoz: \(Format.number(data.count))").foregroundStyle(Color.mutedText)
                        if data.count > limit {
                            Text("Najviše \(Format.number(limit)) redova po uvozu — podeli fajl.").foregroundStyle(Color.danger)
                        }
                        if !isContacts, !targets.contains("email") {
                            Text("Izaberi kolonu u kojoj je mejl adresa.").foregroundStyle(Color.danger)
                        }
                        if let progress { ProgressRow(title: "Uvoz…", progress: progress) }
                    }
                }
            }
            .navigationTitle(isContacts ? "Uvoz kontakata" : "Uvoz leadova")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { SheetBar(confirm: "Uvezi", isDisabled: !isReady, action: run) }
        }
        .interactiveDismissDisabled(progress != nil)
        .fileImporter(
            isPresented: $isPicking,
            allowedContentTypes: [.commaSeparatedText, .tabSeparatedText, .plainText, .text]
        ) { result in
            if case .success(let url) = result { Task { await read(url) } }
        }
        .onChange(of: hasHeader) { Task { await recognize() } }
    }

    private var isReady: Bool {
        !data.isEmpty && data.count <= limit && progress == nil && targets.contains { $0 != "skip" }
            && (isContacts || targets.contains("email"))
    }

    private func column(_ index: Int, _ fields: [Guess.Option]) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Picker(selection: $targets[index]) {
                ForEach(fields, id: \.key) { Text($0.label).tag($0.key) }
            } label: {
                Text(hasHeader ? rows[0][safe: index]?.filled ?? "Kolona \(index + 1)" : "Kolona \(index + 1)")
                    .fontWeight(.medium)
            }
            let sample = data.prefix(3).compactMap { $0[safe: index]?.filled }.joined(separator: " · ")
            if !sample.isEmpty { Text(sample).font(.caption).foregroundStyle(Color.mutedText).lineLimit(1) }
        }
    }

    private func read(_ url: URL) async {
        let isScoped = url.startAccessingSecurityScopedResource()
        defer { if isScoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else { return Toast.show("Fajl ne može da se pročita.", .error) }
        guard data.count <= 10 * 1024 * 1024 else { return Toast.show("Fajl je veći od 10 MB.", .error) }
        let parsed = await Task.detached { CSV.parse(CSV.text(data)) }.value
        guard !parsed.isEmpty else { return Toast.show("Fajl je prazan.", .error) }
        fileName = url.lastPathComponent
        rows = parsed
        await recognize()
    }

    private func recognize() async {
        guard !rows.isEmpty else { return }
        do {
            let fresh = try await API.call(
                Guess.self, "iosGuessColumns", isContacts ? "contacts" : "leads", Array(rows.prefix(50)), hasHeader
            )
            withAnimation {
                targets = fresh.targets
                guess = fresh
            }
        } catch {
            Toast.show(error.localizedDescription, .error)
        }
    }

    private func run() async {
        let data = data
        var created = 0, updated = 0, skipped = 0, invalid = 0, added = 0
        var unknown = Set<String>()
        progress = Progress(done: 0, total: data.count)
        defer { progress = nil }
        do {
            for part in chunks(data, 500) {
                let result: Result
                switch target {
                case .contacts:
                    result = try await API.call(
                        Result.self, "iosImportContacts", part, targets,
                        object(["category": category, "fillEmpty": fillsEmpty])
                    )
                case .campaign(let id):
                    result = try await API.call(
                        Result.self, "iosImportLeads", id, part, targets, hasHeader ? rows[0] : []
                    )
                }
                created += result.created
                updated += result.updated ?? 0
                skipped += result.skipped
                invalid += result.invalid
                added += result.added ?? 0
                unknown.formUnion(result.unknownCategories ?? [])
                progress?.done += part.count
            }
        } catch {
            Toast.show("\(error.localizedDescription) Uvezeno pre greške: \(isContacts ? created : added).", .error)
            app.finished(nil)
            return
        }

        var details: [String] = []
        if !isContacts, created > 0 { details.append("novih kontakata: \(created)") }
        if updated > 0 { details.append("dopunjeno postojećih: \(updated)") }
        if skipped > 0 { details.append("preskočeno: \(skipped)") }
        if invalid > 0 { details.append("neispravnih redova: \(invalid)") }
        if !unknown.isEmpty { details.append("nepoznate kategorije: \(unknown.sorted().prefix(5).joined(separator: ", "))") }
        let summary = isContacts ? "Dodato novih kontakata: \(created)." : "Dodato leadova: \(added)."
        app.finished(summary + (details.isEmpty ? "" : " " + details.joined(separator: ", ") + "."))
        dismiss()
    }
}

extension Array {
    subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}

// MARK: Izvoz

struct ExportSheet: View {
    private struct File: Decodable { let csv: String; let count: Int; let fileName: String }

    @State private var url: URL?
    @State private var count = 0
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Group {
                if let url {
                    ContentUnavailableView {
                        Label("CSV je spreman", systemImage: "tablecells")
                    } description: {
                        Text(Format.count(count, "kontakt", "kontakta", "kontakata"))
                    } actions: {
                        ShareLink(item: url) { Label("Sačuvaj ili podeli", systemImage: "square.and.arrow.up") }
                            .buttonStyle(.glassProminent)
                    }
                } else {
                    LoadState(error: error, retry: load)
                }
            }
            .navigationTitle("Izvoz kontakata")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
        }
        .presentationDetents([.medium])
        .task { await load() }
        // Spisak kontakata ne treba da ostane na telefonu posle deljenja
        .onDisappear { if let url { try? FileManager.default.removeItem(at: url) } }
    }

    private func load() async {
        error = nil
        do {
            let file = try await API.call(File.self, "exportContactsCsv")
            let target = URL.temporaryDirectory.appending(path: file.fileName)
            try Data(file.csv.utf8).write(to: target, options: [.atomic, .completeFileProtection])
            count = file.count
            url = target
        } catch {
            self.error = error.localizedDescription
        }
    }
}

// MARK: Provera domena

struct DomainCheckView: View {
    private struct Entry: Decodable, Identifiable {
        let id: Int
        let name: String
        let email: String
        let problem: String?
        let fix: String?
        let domain: String?
    }

    private struct Entries: Decodable { let contacts: [Entry] }
    private struct Checked: Decodable { let results: [String: String] }

    private struct Group: Identifiable {
        let id: String
        let title: String
        let text: String
    }

    private static let groups = [
        Group(id: "not_found", title: "Domen ne postoji", text: "Na ove adrese mejl sigurno ne može da stigne."),
        Group(id: "no_mail", title: "Domen ne prima poštu", text: "Domen postoji, ali nema mail server (nema MX zapis) ili izričito odbija poštu."),
        Group(id: "invalid", title: "Neispravan format adrese", text: "Polje nije jedna ispravna adresa. Proveri ih pre brisanja: među njima mogu biti i ispravne adrese."),
        Group(id: "typo", title: "Verovatna greška u kucanju", text: "Liči na poznat domen sa slovnom greškom. Bolje je ispraviti adresu u kontaktu nego ga brisati."),
        Group(id: "unknown", title: "Nije moglo da se proveri", text: "DNS nije odgovorio na vreme. To ne znači da je adresa loša — pokušaj ponovo."),
    ]

    private let app = AppModel.shared

    @State private var contacts: [Entry]?
    @State private var statuses: [String: String] = [:]
    @State private var progress: Progress?
    @State private var progressTitle = ""
    @State private var selected: Set<String> = ["not_found", "no_mail"]
    @State private var isDeleting = false

    var body: some View {
        NavigationStack {
            PageForm {
                Section {
                    if let progress {
                        ProgressRow(title: progressTitle, progress: progress)
                    } else {
                        AsyncButton(contacts == nil ? "Pokreni proveru" : "Proveri ponovo", systemImage: "checkmark.shield", action: check)
                    }
                } footer: {
                    Text("Za svaki domen se proverava da li ima mail server (MX zapis). Ne može da potvrdi da konkretno sanduče postoji.")
                }
                if contacts != nil, progress == nil {
                    let found = Self.groups.filter { !entries($0.id).isEmpty }
                    if found.isEmpty {
                        Section { Label("Sve adrese su u redu.", systemImage: "checkmark.circle.fill").foregroundStyle(Tint.emerald.text) }
                    }
                    ForEach(found) { section($0) }
                    if !chosen.isEmpty {
                        Section("Izabrano: \(chosen.count)") {
                            Button("Kopiraj adrese", systemImage: "doc.on.doc") {
                                UIPasteboard.general.string = emails.joined(separator: "\n")
                                Toast.show("Kopirano adresa: \(emails.count).")
                            }
                            AsyncButton("Dodaj na listu blokiranih", systemImage: "nosign", action: block)
                            Button("Prebaci u korpu", systemImage: "trash", role: .destructive) { isDeleting = true }
                        }
                    }
                }
            }
            .navigationTitle("Provera mejl domena")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
            .confirmationDialog(
                "Prebaciti u korpu izabrane kontakte (\(chosen.count))?", isPresented: $isDeleting, titleVisibility: .visible
            ) {
                Button("Prebaci u korpu", role: .destructive) { Task { await delete() } }
            } message: {
                Text("Zakazani mejlovi ovim kontaktima se otkazuju.")
            }
        }
        .interactiveDismissDisabled(progress != nil)
    }

    private func section(_ group: Group) -> some View {
        let entries = entries(group.id)
        return Section {
            if group.id == "unknown" {
                AsyncButton("Proveri ove ponovo", systemImage: "arrow.clockwise") {
                    await check(Array(Set(entries.compactMap(\.domain))))
                }
            } else {
                Toggle("\(group.title) (\(entries.count))", isOn: Binding {
                    selected.contains(group.id)
                } set: { isOn in
                    if isOn { selected.insert(group.id) } else { selected.remove(group.id) }
                })
                .fontWeight(.medium)
            }
            DisclosureGroup("Prikaži adrese") {
                ForEach(entries.prefix(100)) { entry in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(entry.name).font(.subheadline)
                        Text(entry.email + (entry.fix.map { " → \($0)?" } ?? "")).font(.footnote).foregroundStyle(Color.mutedText)
                    }
                }
            }
        } header: {
            if group.id == "unknown" { Text(group.title) }
        } footer: {
            Text(group.text)
        }
    }

    private func entries(_ group: String) -> [Entry] {
        (contacts ?? []).filter { entry in
            if let problem = entry.problem { return problem == group }
            return entry.domain.flatMap { statuses[$0] } == group
        }
    }

    private var chosen: [Entry] { Self.groups.filter { $0.id != "unknown" && selected.contains($0.id) }.flatMap { entries($0.id) } }
    private var emails: [String] { Array(Set(chosen.map(\.email))).sorted() }

    private func check() async {
        progressTitle = "Učitavanje kontakata…"
        progress = Progress(done: 0, total: 0)
        do {
            let fresh = try await API.call(Entries.self, "iosContactEmails").contacts
            statuses = [:]
            contacts = fresh
            await check(Array(Set(fresh.compactMap(\.domain))).sorted())
        } catch {
            progress = nil
            Toast.show(error.localizedDescription, .error)
        }
    }

    private func check(_ domains: [String]) async {
        progressTitle = "Provereno domena"
        progress = Progress(done: 0, total: domains.count)
        for part in chunks(domains, 80) {
            do {
                let results = try await API.call(Checked.self, "checkEmailDomains", part).results
                statuses.merge(results) { $1 }
                progress?.done += part.count
            } catch {
                Toast.show(error.localizedDescription, .error)
                break
            }
        }
        withAnimation { progress = nil }
    }

    private func block() async {
        // Neispravne adrese server ionako ne prima
        let valid = chosen.filter { $0.problem != "invalid" }.map(\.email)
        guard !valid.isEmpty else { return Toast.show("Nema ispravnih adresa za blokiranje.", .error) }
        for part in chunks(Array(Set(valid)), 1000) {
            guard await app.run("addBlocklistEntries", part.joined(separator: "\n")) else { return }
        }
    }

    private func delete() async {
        progressTitle = "Obrisano"
        let ids = chosen.map(\.id)
        let gone = Set(await deleteContacts(ids) { progress = $0 })
        contacts?.removeAll { gone.contains($0.id) }
        progress = nil
    }
}

/// Briše u delovima i vraća koje je obrisao
@MainActor
private func deleteContacts(_ ids: [Int], _ report: (Progress) -> Void) async -> [Int] {
    var deleted: [Int] = []
    report(Progress(done: 0, total: ids.count))
    for part in chunks(Array(Set(ids)), 200) {
        do {
            _ = try await API.call("deleteContactsChunk", [part])
            deleted += part
            report(Progress(done: deleted.count, total: ids.count))
        } catch {
            Toast.show("\(error.localizedDescription) Obrisano pre greške: \(deleted.count).", .error)
            AppModel.shared.finished(nil)
            return deleted
        }
    }
    AppModel.shared.finished("Prebačeno u korpu: \(deleted.count).")
    return deleted
}

// MARK: Brisanje po adresama

struct DeleteByEmailView: View {
    private struct Match: Decodable, Identifiable { let id: Int; let email: String; let name: String; let company: String? }
    private struct Lookup: Decodable { let matches: [Match]; let notFound: [String] }

    @State private var text = ""
    @State private var lookup: Lookup?
    @State private var progress: Progress?
    @State private var isConfirming = false
    @Environment(\.dismiss) private var dismiss

    private var emails: [String] {
        text.components(separatedBy: CharacterSet(charactersIn: ",; \n\r\t")).compactMap(\.filled)
    }

    var body: some View {
        NavigationStack {
            PageForm {
                Section {
                    TextField(String("adresa@firma.rs"), text: $text, axis: .vertical)
                        .lineLimit(5...12)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onChange(of: text) { lookup = nil }
                    AsyncButton("Pronađi kontakte", systemImage: "magnifyingglass", action: find).disabled(emails.isEmpty)
                } header: {
                    Text("Mejl adrese")
                } footer: {
                    Text("Nalepi spisak: svaka adresa u svom redu ili razdvojene zarezom. Kontakti idu u korpu, odakle mogu da se vrate.")
                }
                if let lookup {
                    Section("Pronađeno: \(lookup.matches.count)") {
                        ForEach(lookup.matches.prefix(100)) { match in
                            VStack(alignment: .leading, spacing: 2) {
                                Text([match.name, match.company].compactMap { $0?.filled }.joined(separator: " · "))
                                    .font(.subheadline)
                                Text(match.email).font(.footnote).foregroundStyle(Color.mutedText)
                            }
                        }
                        if let progress {
                            ProgressRow(title: "Obrisano", progress: progress)
                        } else if !lookup.matches.isEmpty {
                            Button("Prebaci u korpu (\(lookup.matches.count))", systemImage: "trash", role: .destructive) {
                                isConfirming = true
                            }
                        }
                    }
                    if !lookup.notFound.isEmpty {
                        Section("Nema u bazi: \(lookup.notFound.count)") {
                            Text(lookup.notFound.prefix(200).joined(separator: "\n"))
                                .font(.footnote.monospaced()).textSelection(.enabled)
                        }
                    }
                }
            }
            .navigationTitle("Obriši po mejlu")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
            .confirmationDialog("Prebaciti pronađene kontakte u korpu?", isPresented: $isConfirming, titleVisibility: .visible) {
                Button("Prebaci u korpu", role: .destructive) {
                    Task {
                        let ids = lookup?.matches.map(\.id) ?? []
                        let deleted = await deleteContacts(ids) { progress = $0 }
                        progress = nil
                        if deleted.count == Set(ids).count { dismiss() }
                    }
                }
            } message: {
                Text("Zakazani mejlovi ovim kontaktima se otkazuju.")
            }
        }
        .interactiveDismissDisabled(progress != nil)
    }

    private func find() async {
        do {
            let found = try await API.call(Lookup.self, "findContactsByEmails", emails)
            withAnimation { lookup = found }
        } catch {
            Toast.show(error.localizedDescription, .error)
        }
    }
}
