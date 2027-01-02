import SwiftUI

/// Pisanje mejla kontaktu, i izmena zakazanog.
struct ComposeView: View {
    enum Target {
        case new(ContactRef)
        case edit(EmailDetail)
    }

    struct ComposeData: Decodable {
        struct Reply: Decodable { let id: Int; let subject: String; let sentAt: Date }
        struct Template: Decodable, Identifiable {
            let id: Int
            let name: String
            let subject: String
            let body: String
            let gaps: [String]
        }

        let gmail: String
        let gmailEmail: String?
        let email: String?
        let blocked: Blocked?
        let signatureBlock: String
        let templates: [Template]
        let ccOptions: [CopyOption]
        let attachments: [Attachment]
        let replyTo: Reply?
        let lastScheduledAt: Date?
        let placeholders: [Placeholder]
    }

    private enum Discard { case close, template(ComposeData.Template) }

    private static let maxAttachments = 15 * 1024 * 1024

    private let app = AppModel.shared
    private let draft: EmailDetail?
    private let contactId: Int?
    private let contactName: String

    @State private var data: ComposeData?
    @State private var error: String?
    @State private var editor: HTMLEditorModel
    @State private var to: String
    @State private var subject: String
    @State private var template: Int?
    @State private var templateGaps: [String] = []
    @State private var cc: Set<Int>
    @State private var bcc: Set<Int>
    @State private var attachments: Set<Int>
    @State private var asReply = true
    @State private var scheduledAt: Date?
    @State private var blocked: [String: Blocked] = [:]
    @State private var confirmedAddress: String?

    /// Nešto je izabrano ili otkucano van samog teksta
    @State private var isTouched = false
    @State private var discard: Discard?
    @State private var isScheduling = false
    @State private var isPickingCopies = false
    @State private var isPickingFiles = false
    @State private var headerHeight: CGFloat = 200
    @FocusState private var focus: Field?
    @Environment(\.dismiss) private var dismiss

    private enum Field { case to, subject }

    init(_ target: Target) {
        switch target {
        case .new(let contact):
            draft = nil
            contactId = contact.id
            contactName = contact.name
        case .edit(let email):
            draft = email
            contactId = email.contactId
            contactName = email.contactName ?? email.toEmail
        }
        _editor = State(initialValue: HTMLEditorModel(draft?.html ?? ""))
        _to = State(initialValue: draft?.toEmail ?? "")
        _subject = State(initialValue: draft?.subject ?? "")
        _cc = State(initialValue: Set(draft?.ccIds ?? []))
        _bcc = State(initialValue: Set(draft?.bccIds ?? []))
        _attachments = State(initialValue: Set(draft?.attachmentIds ?? []))
        _scheduledAt = State(initialValue: draft?.scheduledAt)
    }

    var body: some View {
        NavigationStack {
            Group {
                if let data {
                    if data.gmail == "connected" { composer(data) } else { connect(data) }
                } else {
                    LoadState(error: error, retry: load)
                }
            }
            .background(Color.page)
            .navigationTitle(draft == nil ? "Novi mejl" : "Izmeni mejl")
            .navigationSubtitle(contactName)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetBar(
                    confirm: draft != nil ? "Sačuvaj" : scheduledAt == nil ? "Pošalji" : "Zakaži",
                    isDisabled: !isReady,
                    cancel: { if isDirty { discard = .close } else { dismiss() } },
                    action: send
                )
            }
        }
        .interactiveDismissDisabled(isDirty)
        .task { if data == nil { await load() } }
        .sheet(isPresented: $isScheduling) {
            ScheduleSheet(date: touched($scheduledAt), last: data?.lastScheduledAt, isEdit: draft != nil)
        }
        .sheet(isPresented: $isPickingCopies) { copies }
        .sheet(isPresented: $isPickingFiles) { files }
        .confirmationDialog(
            discardTitle, isPresented: Binding { discard != nil } set: { if !$0 { discard = nil } },
            titleVisibility: .visible, presenting: discard
        ) { action in
            switch action {
            case .close: Button("Odbaci", role: .destructive) { dismiss() }
            case .template(let template): Button("Zameni tekst", role: .destructive) { apply(template) }
            }
        } message: { action in
            switch action {
            case .close: Text("Napisan tekst neće biti sačuvan.")
            case .template: Text("Šablon menja ceo tekst mejla, i ono što je već napisano.")
            }
        }
    }

    private var discardTitle: String {
        if case .template = discard { return "Zameniti napisani tekst?" }
        return draft == nil ? "Odbaciti mejl?" : "Odbaciti izmene mejla?"
    }

    // MARK: Stanje

    private var isDirty: Bool { data?.gmail == "connected" && (isTouched || editor.isDirty) }
    private var address: String { to.trimmed.lowercased() }
    private var block: Blocked? { blocked[address] }
    private var reply: ComposeData.Reply? { draft == nil && asReply ? data?.replyTo : nil }
    private var isSubjectLocked: Bool { reply != nil || draft?.isReply == true }
    private var finalSubject: String { reply?.subject ?? subject }

    private var attachmentBytes: Int {
        (data?.attachments ?? []).filter { attachments.contains($0.id) }.reduce(0) { $0 + $1.sizeBytes }
    }

    private var isReady: Bool {
        data?.gmail == "connected" && !address.isEmpty && finalSubject.filled != nil && !editor.isEmpty
            && attachmentBytes <= Self.maxAttachments && (block == nil || confirmedAddress == address)
    }

    /// Polja iz teksta koja su ovom kontaktu prazna
    private var gaps: [String] {
        let text = "\(finalSubject)\n\(editor.html)"
        let empty = (data?.placeholders ?? []).filter { $0.example == nil && text.contains("{{\($0.key)}}") }.map(\.label)
        var seen = Set<String>()
        return (templateGaps + empty).filter { seen.insert($0).inserted }
    }

    private func touched<T>(_ binding: Binding<T>) -> Binding<T> {
        Binding { binding.wrappedValue } set: {
            binding.wrappedValue = $0
            isTouched = true
        }
    }

    // MARK: Izgled

    private func composer(_ data: ComposeData) -> some View {
        VStack(spacing: 0) {
            if editor.isFocused {
                summary.transition(.opacity)
            } else {
                // Na malom telefonu zaglavlje se lista, a tekst uvek ima mesta
                ScrollView {
                    header(data).onGeometryChange(for: CGFloat.self, of: \.size.height) { headerHeight = $0 }
                }
                .scrollBounceBehavior(.basedOnSize)
                .frame(maxHeight: min(headerHeight, 380))
                .transition(.opacity)
            }
            Divider().overlay(Color.line)
            HTMLEditor(model: editor, placeholder: "Tekst mejla…", placeholders: data.placeholders)
        }
        .animation(.snappy(duration: 0.28), value: editor.isFocused)
    }

    /// Dok se piše, zaglavlje je jedan red
    private var summary: some View {
        Button { editor.blur() } label: {
            HStack(spacing: 8) {
                Text(finalSubject.filled ?? "Bez naslova").fontWeight(.medium).lineLimit(1)
                Text(to).foregroundStyle(Color.mutedText).lineLimit(1)
                Spacer(minLength: 0)
                Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(Color.mutedText)
            }
            .font(.subheadline)
            .padding(.horizontal, 16)
            .frame(height: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Prikaži primaoca, naslov i slanje")
    }

    private func header(_ data: ComposeData) -> some View {
        VStack(spacing: 0) {
            row("Prima") {
                TextField(String("ime@firma.rs"), text: touched($to))
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .focused($focus, equals: .to)
                    .submitLabel(.next)
                    .onSubmit { focus = .subject }
            }
            if let block {
                BlockedNotice(blocked: block, isConfirmed: Binding { confirmedAddress == address } set: {
                    confirmedAddress = $0 ? address : nil
                })
                .padding(.horizontal, 16)
                .padding(.bottom, 10)
            } else if data.email?.filled == nil, draft == nil {
                hint("Kontakt nema sačuvanu adresu — upiši je ovde. U njegove podatke se ne upisuje.")
            }

            row("Naslov") {
                TextField("Naslov mejla", text: isSubjectLocked ? .constant(finalSubject) : touched($subject))
                    .disabled(isSubjectLocked)
                    .foregroundStyle(isSubjectLocked ? Color.mutedText : .primary)
                    .focused($focus, equals: .subject)
                    .submitLabel(.next)
                    .onSubmit { editor.focus() }
            }
            if draft == nil, let previous = data.replyTo {
                Toggle(isOn: touched($asReply)) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Odgovor na prethodni mejl").font(.subheadline)
                        Text("U istoj niti kao mejl od \(Format.date(previous.sentAt))")
                            .font(.caption).foregroundStyle(Color.mutedText)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                Divider().overlay(Color.line)
            }

            PillRow {
                if !data.templates.isEmpty {
                    FilterMenu(title: data.templates.first { $0.id == template }?.name ?? "Šablon", isOn: template != nil) {
                        ForEach(data.templates) { item in
                            Button(item.name) { choose(item) }
                        }
                    }
                }
                FilterPill(title: scheduledAt.map { "Zakazano: \(Format.dateTime($0))" } ?? (draft == nil ? "Pošalji odmah" : "Što pre"), isOn: scheduledAt != nil) {
                    isScheduling = true
                }
                if !data.attachments.isEmpty {
                    FilterPill(title: "Prilozi", count: attachments.isEmpty ? nil : attachments.count, isOn: !attachments.isEmpty) {
                        isPickingFiles = true
                    }
                }
                if !data.ccOptions.isEmpty {
                    let count = cc.count + bcc.count
                    FilterPill(title: "CC / BCC", count: count == 0 ? nil : count, isOn: count > 0) { isPickingCopies = true }
                }
            }
            .padding(.vertical, 4)

            if attachmentBytes > Self.maxAttachments {
                hint("Prilozi su preveliki (\(Format.bytes(attachmentBytes)), a najviše je \(Format.bytes(Self.maxAttachments))).", color: .danger)
            }
            if !gaps.isEmpty {
                Note(
                    text: "Kontakt nema upisano: \(gaps.joined(separator: ", ")). Na tim mestima u mejlu ne piše ništa, pa pročitaj tekst pre slanja.",
                    tint: .amber, symbol: "exclamationmark.triangle"
                )
                .padding(.horizontal, 16)
                .padding(.bottom, 10)
            }
            if let sender = data.gmailEmail { hint("Šalje se sa \(sender) i evidentira kao kontaktiranje.") }
        }
    }

    private func row(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Text(title).font(.subheadline).foregroundStyle(Color.mutedText).frame(width: 56, alignment: .leading)
                content()
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 46)
            Divider().overlay(Color.line)
        }
    }

    private func hint(_ text: String, color: Color = .mutedText) -> some View {
        Text(text)
            .font(.caption)
            .foregroundStyle(color)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
    }

    private func connect(_ data: ComposeData) -> some View {
        ContentUnavailableView {
            Label("Gmail nije povezan", systemImage: "envelope.badge")
        } description: {
            Text(data.gmail == "broken"
                ? "Veza sa Gmail nalogom je istekla ili je opozvana. Poveži nalog ponovo da bi mogao da šalješ mejlove."
                : "Da bi slao mejlove iz aplikacije, prvo poveži svoj Gmail nalog. Mejlovi se šalju sa tvoje adrese, a odgovori stižu u tvoje sanduče.")
        } actions: {
            AsyncButton("Poveži Gmail") { if await GmailConnect.personal() { await load() } }
                .buttonStyle(.glassProminent)
        }
    }

    private var copies: some View {
        NavigationStack {
            PageForm {
                ForEach([("CC", $cc), ("BCC", $bcc)], id: \.0) { title, selection in
                    Section(title) {
                        ForEach(data?.ccOptions ?? []) { option in
                            CheckRow(title: option.label?.filled ?? option.email, detail: option.label?.filled == nil ? nil : option.email, isOn: member(option.id, touched(selection)))
                        }
                    }
                }
            }
            .navigationTitle("CC i BCC")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
        }
        .presentationDetents([.medium, .large])
    }

    private var files: some View {
        NavigationStack {
            PageForm {
                Section {
                    ForEach(data?.attachments ?? []) { file in
                        CheckRow(title: file.name, detail: Format.bytes(file.sizeBytes), isOn: member(file.id, touched($attachments)))
                    }
                } footer: {
                    Text("Ukupno \(Format.bytes(attachmentBytes)), najviše \(Format.bytes(Self.maxAttachments)).")
                }
            }
            .navigationTitle("Prilozi")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
        }
        .presentationDetents([.medium, .large])
    }

    // MARK: Radnje

    private func load() async {
        guard let contactId else {
            error = "Kontakt ovog mejla više ne postoji."
            return
        }
        do {
            let fresh = try await API.call(ComposeData.self, "iosCompose", contactId)
            let wasFirst = data == nil
            if let email = fresh.email?.trimmed.lowercased(), let block = fresh.blocked { blocked[email] = block }
            if draft == nil, wasFirst {
                to = fresh.email ?? ""
                if editor.isEmpty { editor.set(fresh.signatureBlock) }
            }
            data = fresh
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func choose(_ item: ComposeData.Template) {
        if editor.isDirty, !editor.isEmpty { discard = .template(item) } else { apply(item) }
    }

    private func apply(_ item: ComposeData.Template) {
        template = item.id
        templateGaps = item.gaps
        subject = item.subject
        editor.set(item.body)
        isTouched = true
    }

    private func send() async {
        let date: Any? = if let scheduledAt {
            ISODate.string(scheduledAt)
        } else {
            // Zakazan mejl ostaje u redu: „što pre” pomera termin na sad
            draft == nil ? nil : ISODate.string(.now)
        }
        var input = object([
            "to": to, "cc": Array(cc), "bcc": Array(bcc), "subject": finalSubject, "body": editor.html,
            "attachmentIds": Array(attachments), "templateId": template,
            "allowBlocked": block != nil && confirmedAddress == address,
        ])
        if let date { input["scheduledAt"] = date }

        do {
            let response: Data
            if let draft {
                response = try await API.call("updateScheduledEmail", [draft.id, input])
            } else {
                input["contactId"] = contactId
                input["replyToEmailId"] = reply?.id ?? NSNull()
                response = try await API.call("composeEmail", [input])
            }
            struct Message: Decodable { let message: String? }
            app.finished(try? API.decoder.decode(Message.self, from: response).message)
            dismiss()
        } catch let failure as Failure {
            struct Refusal: Decodable { let blocked: Blocked }
            if let data = failure.data, let refusal = try? API.decoder.decode(Refusal.self, from: data) {
                withAnimation { blocked[address] = refusal.blocked }
                editor.blur()
            }
            Toast.show(failure.message, .error)
            // Neuspelo slanje je promenilo status kontakta
            app.finished(nil)
        } catch {
            Toast.show(error.localizedDescription, .error)
        }
    }
}

/// Član skupa kao prekidač
func member<ID: Hashable>(_ id: ID, _ set: Binding<Set<ID>>) -> Binding<Bool> {
    Binding { set.wrappedValue.contains(id) } set: { isOn in
        if isOn { set.wrappedValue.insert(id) } else { set.wrappedValue.remove(id) }
    }
}

struct CheckRow: View {
    let title: String
    var detail: String?
    @Binding var isOn: Bool

    var body: some View {
        Button { isOn.toggle() } label: {
            HStack(spacing: 12) {
                Image(systemName: isOn ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(isOn ? Color.accentColor : .mutedText)
                    .contentTransition(.symbolEffect(.replace))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                    if let detail = detail?.filled { Text(detail).font(.footnote).foregroundStyle(Color.mutedText) }
                }
                Spacer(minLength: 0)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

// MARK: Zakazivanje

private struct ScheduleSheet: View {
    let last: Date?
    let isEdit: Bool
    @Binding var date: Date?

    @State private var isLater: Bool
    @State private var selection: Date
    @Environment(\.dismiss) private var dismiss

    init(date: Binding<Date?>, last: Date?, isEdit: Bool) {
        _date = date
        self.last = last
        self.isEdit = isEdit
        _isLater = State(initialValue: true)
        _selection = State(initialValue: date.wrappedValue ?? last.map(Self.suggestion) ?? Self.nextHour)
    }

    var body: some View {
        NavigationStack {
            PageForm {
                Section {
                    Picker("Slanje", selection: $isLater.animation(.snappy)) {
                        Text(isEdit ? "Što pre" : "Odmah").tag(false)
                        Text("Zakaži").tag(true)
                    }
                    .pickerStyle(.segmented)
                }
                if isLater {
                    Section {
                        if let last {
                            let suggested = Self.suggestion(last)
                            Button("\(last > .now ? "Kao prošli put" : "Kao prošli put, sledeći radni dan"): \(Format.dateTime(suggested))") {
                                withAnimation { selection = suggested }
                            }
                            .font(.subheadline)
                        }
                        DatePicker("Vreme", selection: $selection, in: Date.now...Date.now.addingTimeInterval(60 * 86_400))
                            .datePickerStyle(.graphical)
                    } footer: {
                        Text("Najviše 60 dana unapred. Može da se izmeni ili otkaže do slanja.")
                    }
                }
            }
            .navigationTitle("Vreme slanja")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetBar(confirm: "Potvrdi") {
                    date = isLater ? selection : nil
                    dismiss()
                }
            }
        }
        .presentationDetents([.large])
    }

    private static var nextHour: Date {
        Calendar.current.nextDate(after: .now, matching: DateComponents(minute: 0), matchingPolicy: .nextTime) ?? .now
    }

    /// Prošli termin ako još nije prošao, inače isto vreme prvog dana za
    /// slanje (ponedeljak–četvrtak)
    private static func suggestion(_ last: Date) -> Date {
        if last > .now { return last }
        let calendar = Calendar.current
        let time = calendar.dateComponents([.hour, .minute], from: last)
        var slot = calendar.date(bySettingHour: time.hour ?? 9, minute: time.minute ?? 0, second: 0, of: .now) ?? .now
        while slot <= .now || !(2...5).contains(calendar.component(.weekday, from: slot)) {
            slot = calendar.date(byAdding: .day, value: 1, to: slot) ?? slot.addingTimeInterval(86_400)
        }
        return slot
    }
}
