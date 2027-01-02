import SwiftUI

/// Poslati i zakazani mejlovi, i kontakti kojima treba pisati ponovo.
struct EmailsView: View {
    private enum Filter: String, CaseIterable, Identifiable {
        case all, scheduled, sent, failed

        var id: String { rawValue }
        var label: String {
            switch self {
            case .all: "Svi"
            case .scheduled: "Zakazani"
            case .sent: "Poslati"
            case .failed: "Neuspešni"
            }
        }
    }

    private let app = AppModel.shared

    @State private var screen = Screen<EmailsData>("mejlovi")
    @State private var filter = Filter.all
    @State private var opened: EmailRef?
    @State private var draft: EmailDetail?
    @State private var sheet: ContactSheet?
    @State private var isEditingSignature = false
    @State private var limits = (followUp: 5, call: 5)

    var body: some View {
        Group {
            if let data = screen.value {
                content(data)
            } else {
                LoadState(error: screen.error) { await screen.load() }.background(Color.page)
            }
        }
        .navigationTitle("Mejlovi")
        .live(screen)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Podešavanja mejla", systemImage: "ellipsis") {
                    Button("Potpis", systemImage: "signature") { isEditingSignature = true }
                    if let connection = screen.value?.connection {
                        Section(connection.googleEmail) {
                            Button("Poveži Gmail ponovo", systemImage: "arrow.triangle.2.circlepath") {
                                Task { await GmailConnect.personal() }
                            }
                            Button("Prekini vezu sa Gmail-om", systemImage: "xmark.circle", role: .destructive) {
                                Task { await app.run("disconnectGmail") }
                            }
                        }
                    }
                }
                .disabled(screen.value == nil)
            }
        }
        .contactSheets($sheet)
        .sheet(item: $opened) { EmailPreview(id: $0.id) }
        .sheet(item: $draft) { ComposeView(.edit($0)) }
        .sheet(isPresented: $isEditingSignature) {
            SignatureEditor(signature: screen.value?.signature, placeholders: screen.value?.placeholders ?? [])
        }
    }

    private func content(_ data: EmailsData) -> some View {
        List {
            if let notice = GmailConnect.notice(data.connection) {
                VStack(alignment: .leading, spacing: 12) {
                    Note(text: notice, tint: data.connection == nil ? .primary : .amber, symbol: "envelope.badge")
                    AsyncButton(data.connection == nil ? "Poveži Gmail" : "Poveži ponovo", systemImage: "link") {
                        await GmailConnect.personal()
                    }
                    .buttonStyle(.action())
                }
                .padding(16)
                .barRow()
            }

            if !data.followUp.isEmpty {
                queue(
                    "Za follow up", data.followUp, limits.followUp,
                    "Prošlo je dovoljno radnih dana od prvog kontaktiranja, a odgovor nije evidentiran."
                ) { limits.followUp += 25 } action: { item in
                    Button("Pošalji follow up", systemImage: "envelope") { sheet = .compose(item.ref) }
                        .buttonStyle(.action())
                        .disabled(item.email?.filled == nil)
                }
            }
            if !data.call.isEmpty {
                queue(
                    "Za poziv", data.call, limits.call,
                    "Ni na follow up nije stigao odgovor — sledeći korak je poziv telefonom."
                ) { limits.call += 25 } action: { item in
                    CallButton(phone: item.phone)
                    Button("Evidentiraj poziv") { sheet = .logCall(item.ref) }.buttonStyle(.action(.outline))
                }
            }

            Section {
                let emails = data.emails.filter { email in
                    switch filter {
                    case .all: true
                    case .scheduled: email.status == "scheduled" || email.status == "sending"
                    case .sent: email.status == "sent"
                    case .failed: email.status == "failed"
                    }
                }
                if emails.isEmpty {
                    EmptyNote(
                        title: filter == .all ? "Još nema mejlova" : "Nema mejlova",
                        symbol: "paperplane",
                        text: filter == .all ? "Mejl se piše iz kontakta." : nil
                    )
                    .barRow()
                }
                ForEach(emails) { row($0) }
            } header: {
                PillRow {
                    ForEach(Filter.allCases) { item in
                        FilterPill(title: item.label, isOn: filter == item) { filter = item }
                    }
                }
                .textCase(nil)
                .listRowInsets(EdgeInsets())
                .background(Color.page)
            }
        }
        .pageList()
    }

    // MARK: Redovi

    private func row(_ email: EmailsData.Email) -> some View {
        Button {
            opened = EmailRef(id: email.id)
        } label: {
            HStack(alignment: .top, spacing: 12) {
                Initials(name: email.contactName ?? email.toEmail)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(email.contactName?.filled ?? email.toEmail).font(.body.weight(.medium)).lineLimit(1)
                        Spacer(minLength: 8)
                        Text(Format.short(email.sentAt ?? email.scheduledAt))
                            .font(.footnote).monospacedDigit().foregroundStyle(Color.mutedText)
                    }
                    Text(email.subject.filled ?? "(bez naslova)").font(.subheadline).lineLimit(1)
                    HStack(spacing: 8) {
                        EmailStatusBadge(status: email.status)
                        if email.status == "scheduled" {
                            Text("za \(Format.dateTime(email.scheduledAt))")
                                .font(.caption).monospacedDigit().foregroundStyle(Color.mutedText)
                        }
                    }
                    if let error = email.error?.filled {
                        Text(error).font(.caption).foregroundStyle(Color.danger).lineLimit(3)
                    }
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .plainRow()
        .swipeActions(edge: .trailing) {
            if email.status == "scheduled" {
                Button("Otkaži", systemImage: "xmark", role: .destructive) { cancel(email) }
                Button("Izmeni", systemImage: "pencil") { edit(email) }.tint(.accentColor)
            }
        }
        .contextMenu {
            Button("Prikaži", systemImage: "eye") { opened = EmailRef(id: email.id) }
            if let contact = email.contactId {
                Button("Otvori kontakt", systemImage: "person") { app.push(.contact(contact)) }
            }
            if email.status == "scheduled" {
                Button("Izmeni", systemImage: "pencil") { edit(email) }
                Button("Otkaži slanje", systemImage: "xmark", role: .destructive) { cancel(email) }
            }
        }
    }

    private func edit(_ email: EmailsData.Email) {
        Task {
            do {
                draft = try await EmailDetail.load(email.id)
            } catch {
                Toast.show(error.localizedDescription, .error)
            }
        }
    }

    private func cancel(_ email: EmailsData.Email) {
        Task { await app.run("cancelScheduledEmail", email.id) }
    }

    private func queue(
        _ title: String,
        _ items: [EmailsData.QueueItem],
        _ limit: Int,
        _ text: String,
        more: @escaping () -> Void,
        @ViewBuilder action: @escaping (EmailsData.QueueItem) -> some View
    ) -> some View {
        Card(title: "\(title) (\(items.count))", symbol: title == "Za poziv" ? "phone.arrow.up.right" : "arrowshape.turn.up.right") {
            Text(text).font(.footnote).foregroundStyle(Color.mutedText)
            Rows(data: Array(items.prefix(limit))) { item in
                VStack(alignment: .leading, spacing: 10) {
                    Button { app.push(.contact(item.contactId)) } label: {
                        HStack(spacing: 12) {
                            Initials(name: item.name, size: 36)
                            VStack(alignment: .leading, spacing: 2) {
                                Text([item.name, item.company].compactMap { $0?.filled }.joined(separator: " · "))
                                    .font(.subheadline.weight(.medium))
                                    .multilineTextAlignment(.leading)
                                Text("Kontaktiran pre \(Format.count(item.workingDaysAgo, "radnog dana", "radna dana", "radnih dana")) (\(Format.date(item.lastContactAt)))")
                                    .font(.caption).foregroundStyle(Color.mutedText)
                            }
                            Spacer(minLength: 0)
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    FlowLayout(spacing: 8) {
                        action(item)
                        AsyncButton("Dobijen odgovor") { await app.run("markReplyReceived", item.contactId) }
                            .buttonStyle(.action(.outline))
                    }
                }
            }
            if items.count > limit {
                Button("Prikaži još (ostalo \(items.count - limit))") { withAnimation { more() } }
                    .buttonStyle(.action(.secondary, wide: true))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 7)
        .barRow()
    }
}

private struct CallButton: View {
    let phone: String?

    @Environment(\.openURL) private var openURL

    var body: some View {
        if let url = Format.phoneURL(phone) {
            Button("Pozovi", systemImage: "phone") { openURL(url) }.buttonStyle(.action())
        }
    }
}

// MARK: Gmail

@MainActor
enum GmailConnect {
    static func notice(_ connection: EmailsData.Connection?) -> String? {
        guard let connection else {
            return "Poveži svoj Gmail nalog da bi slao mejlove iz aplikacije. Mejlovi odlaze sa tvoje adrese, a odgovori stižu u tvoje sanduče."
        }
        guard connection.status == "broken" else { return nil }
        return "Veza sa nalogom \(connection.googleEmail) više ne važi (pristup je opozvan ili je istekao). Poveži nalog ponovo da bi slanje radilo."
    }

    @discardableResult
    static func personal() async -> Bool {
        await connect(.personal, success: "Gmail nalog je povezan.", errors: [
            "denied": "Povezivanje je otkazano na Google strani.",
            "mismatch": "Izabran je drugi Google nalog. Poveži onaj kojim se prijavljuješ.",
            "google": "Google nije izdao dozvolu za slanje. Proveri da je pri odobravanju čekirano slanje mejlova, pa pokušaj ponovo.",
            "db": "Veza je odobrena, ali nije sačuvana jer baza nije spremna. Javi administratoru.",
        ])
    }

    @discardableResult
    static func campaigns() async -> Bool {
        await connect(.campaigns, success: "Gmail nalog je dodat.", errors: [
            "denied": "Povezivanje je otkazano na Google strani.",
            "google": "Google nije izdao dozvolu. Pokušaj ponovo.",
            "scope": "Nalog nije povezan jer nisu odobrene sve dozvole. Čekiraj slanje i čitanje mejlova, pa pokušaj ponovo.",
            "db": "Veza je odobrena, ali nije sačuvana jer baza nije spremna.",
        ])
    }

    private static func connect(_ kind: Session.Gmail, success: String, errors: [String: String]) async -> Bool {
        do {
            // Zatvoren prozor nije greška
            guard let outcome = try await Session.shared.connectGmail(kind) else { return false }
            if outcome == "connected" {
                AppModel.shared.finished(success)
                return true
            }
            Toast.show(errors[outcome] ?? "Povezivanje Gmail naloga nije uspelo. Pokušaj ponovo.", .error)
        } catch {
            Toast.show("Povezivanje Gmail naloga nije uspelo. Pokušaj ponovo.", .error)
        }
        return false
    }
}

// MARK: Potpis

struct SignatureEditor: View {
    let placeholders: [Placeholder]
    private let app = AppModel.shared

    @State private var editor: HTMLEditorModel
    @State private var isDiscarding = false
    @Environment(\.dismiss) private var dismiss

    init(signature: String?, placeholders: [Placeholder]) {
        self.placeholders = placeholders
        _editor = State(initialValue: HTMLEditorModel(signature ?? ""))
    }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 0) {
                Text("Dodaje se na kraj svakog mejla koji sastaviš. Pre slanja može da se izmeni za taj mejl.")
                    .font(.footnote)
                    .foregroundStyle(Color.mutedText)
                    .padding(16)
                Divider()
                HTMLEditor(model: editor, placeholder: "Srdačan pozdrav…", placeholders: placeholders)
            }
            .background(Color.page)
            .navigationTitle("Potpis")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetBar(isDisabled: !editor.isDirty, cancel: { if editor.isDirty { isDiscarding = true } else { dismiss() } }) {
                    if await app.run("updateEmailSignature", editor.html) { dismiss() }
                }
            }
            .confirmationDialog("Odbaciti izmene potpisa?", isPresented: $isDiscarding, titleVisibility: .visible) {
                Button("Odbaci", role: .destructive) { dismiss() }
            }
        }
        .interactiveDismissDisabled(editor.isDirty)
    }
}

// MARK: Pregled mejla

struct EmailDetail: Decodable, Identifiable {
    let id: Int
    let contactId: Int?
    let contactName: String?
    let toEmail: String
    let cc: [String]
    let bcc: [String]
    let subject: String
    let body: String
    let status: String
    let scheduledAt: Date
    let sentAt: Date?
    let error: String?
    let attachments: [Attachment]
    let ccIds: [Int]
    let bccIds: [Int]
    let attachmentIds: [Int]
    let isReply: Bool

    static func load(_ id: Int) async throws -> EmailDetail {
        struct Response: Decodable { let email: EmailDetail }
        return try await API.call(Response.self, "getEmailDetails", id).email
    }

    /// Stariji mejlovi su običan tekst
    var html: String { HTMLText.html(body) }
}

enum HTMLText {
    static func html(_ text: String) -> String {
        if text.range(of: "</?[a-zA-Z][\\s\\S]*>", options: .regularExpression) != nil { return text }
        return text
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\n", with: "<br>")
    }
}

struct EmailPreview: View {
    let id: Int

    private let app = AppModel.shared

    @State private var email: EmailDetail?
    @State private var error: String?
    @State private var isEditing = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                if let email {
                    content(email)
                } else {
                    LoadState(error: error, retry: load).background(Color.page)
                }
            }
            .navigationTitle("Mejl")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                CloseButton()
                if let email, email.status == "scheduled" {
                    ToolbarItem(placement: .primaryAction) {
                        Menu("Radnje", systemImage: "ellipsis") {
                            Button("Izmeni", systemImage: "pencil") { isEditing = true }
                            Button("Otkaži slanje", systemImage: "xmark", role: .destructive) {
                                Task { if await app.run("cancelScheduledEmail", id) { dismiss() } }
                            }
                        }
                    }
                }
            }
        }
        .task { await load() }
        .sheet(isPresented: $isEditing, onDismiss: { Task { await load() } }) {
            if let email { ComposeView(.edit(email)) }
        }
    }

    private func content(_ email: EmailDetail) -> some View {
        CardScroll {
            Text(email.subject.filled ?? "(bez naslova)").font(.title3.weight(.semibold)).textSelection(.enabled)
            EmailStatusBadge(status: email.status)
            Card {
                Field(label: "Prima", value: [email.contactName, email.toEmail].compactMap { $0?.filled }.joined(separator: " · "))
                Field(label: "CC", value: email.cc.joined(separator: ", "))
                Field(label: "BCC", value: email.bcc.joined(separator: ", "))
                Field(
                    label: email.sentAt == nil ? "Zakazan za" : "Poslat",
                    value: Format.dateTime(email.sentAt ?? email.scheduledAt)
                )
            }
            if let error = email.error?.filled { Note(text: error, tint: .red, symbol: "exclamationmark.triangle") }
            Card(padding: 4) { HTMLView(html: email.html) }
            if !email.attachments.isEmpty {
                Card(title: "Prilozi", symbol: "paperclip") {
                    ForEach(email.attachments) { file in
                        LabeledContent(file.name, value: Format.bytes(file.sizeBytes)).font(.subheadline)
                    }
                }
            }
        }
    }

    private func load() async {
        do {
            email = try await EmailDetail.load(id)
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }
}
