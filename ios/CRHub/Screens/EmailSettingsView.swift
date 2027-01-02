import SwiftUI
import UniformTypeIdentifiers

/// Mejl šabloni, prilozi, CC/BCC adrese i podsetnici
struct EmailSettingsView: View {
    fileprivate enum Sheet: Identifiable {
        case template(EmailSettings.Template?), draft(EmailSettings.Template), use(EmailSettings.Template)
        case mail, copy, attachment(URL)

        var id: String {
            switch self {
            case .template(let template): "template\(template?.id ?? 0)"
            case .draft: "draft"
            case .use(let template): "use\(template.id)"
            case .mail: "mail"
            case .copy: "copy"
            case .attachment(let url): url.absoluteString
            }
        }
    }

    /// U prozoru iznad niza mejlova kampanja je već otvorena
    var linksToCampaigns = true

    private let app = AppModel.shared

    @State private var screen = Screen<EmailSettings>("sabloni")
    @State private var sheet: Sheet?
    @State private var deleting: EmailSettings.Template?
    @State private var isPicking = false

    var body: some View {
        Group {
            if let data = screen.value {
                CardScroll {
                    templates(data.templates)
                    attachments(data.attachments)
                    copies(data.ccOptions)
                    FollowUpCard(settings: data.followUpSettings).id(data.followUpSettings)
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationTitle("Mejl šabloni")
        .live(screen)
        .sheet(item: $sheet) { item in
            switch item {
            case .template(let template): TemplateEditor(template: template, placeholders: screen.value?.placeholders ?? [])
            case .draft(let draft):
                TemplateEditor(draft: draft, placeholders: screen.value?.placeholders ?? [], existing: (screen.value?.templates ?? []).map {
                    TemplateName(id: $0.id, name: $0.name, subject: $0.subject)
                })
            case .use(let template): UseInCampaignSheet(template: template)
            case .mail: CampaignMailSheet { self.sheet = .draft($0) }
            case .copy: CopyForm()
            case .attachment(let url): AttachmentForm(file: url)
            }
        }
        .fileImporter(isPresented: $isPicking, allowedContentTypes: [.item]) { result in
            if case .success(let url) = result { sheet = .attachment(url) }
        }
        .confirmationDialog(
            "Obrisati šablon „\(deleting?.name ?? "")”?",
            isPresented: Binding { deleting != nil } set: { if !$0 { deleting = nil } }, titleVisibility: .visible, presenting: deleting
        ) { template in
            Button("Obriši", role: .destructive) { Task { await app.run("deleteEmailTemplate", template.id) } }
        } message: { _ in
            Text("Ovo ne može da se vrati.")
        }
    }

    private func templates(_ templates: [EmailSettings.Template]) -> some View {
        Card(title: "Šabloni mejlova", symbol: "doc.text") {
            Text("U naslovu i telu možeš da koristiš polja kao {{ime}}, {{oslovljavanje}} („Poštovani Predraže”) ili {{firma}}. Pri izboru šablona se zamenjuju podacima kontakta. Isti šabloni se biraju i u nizu mejlova svake kampanje.")
                .font(.footnote).foregroundStyle(Color.mutedText)
            FlowLayout(spacing: 8) {
                Button("Dodaj šablon", systemImage: "plus") { sheet = .template(nil) }.buttonStyle(.action(.primary))
                if linksToCampaigns {
                    Button("Uzmi iz kampanje", systemImage: "megaphone") { sheet = .mail }.buttonStyle(.action(.outline))
                }
            }
            if templates.isEmpty { empty("Još nema šablona.") }
            Rows(data: templates) { template in
                HStack {
                    Button { sheet = .template(template) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(template.name).font(.subheadline.weight(.medium))
                            Text(template.subject).font(.footnote).foregroundStyle(Color.mutedText).lineLimit(1)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    if linksToCampaigns {
                        icon("Koristi šablon \(template.name) u kampanji", "megaphone") { sheet = .use(template) }
                    }
                    remove("Obriši šablon \(template.name)") { deleting = template }
                }
            }
        }
    }

    private func attachments(_ attachments: [Attachment]) -> some View {
        Card(title: "Prilozi", symbol: "paperclip") {
            Text("Najviše 10 MB po fajlu.").font(.footnote).foregroundStyle(Color.mutedText)
            Button("Dodaj prilog", systemImage: "plus") { isPicking = true }.buttonStyle(.action(.outline))
            if attachments.isEmpty { empty("Još nema priloga.") }
            Rows(data: attachments) { file in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(file.name).font(.subheadline.weight(.medium)).lineLimit(1).truncationMode(.middle)
                        Text(Format.bytes(file.sizeBytes)).font(.footnote).foregroundStyle(Color.mutedText)
                    }
                    Spacer()
                    remove("Obriši prilog \(file.name)") { Task { await app.run("deleteAttachmentTemplate", file.id) } }
                }
            }
        }
    }

    private func copies(_ options: [CopyOption]) -> some View {
        Card(title: "CC / BCC adrese", symbol: "person.2") {
            Text("Pri pisanju mejla CC i BCC mogu da se izaberu samo sa ove liste.").font(.footnote).foregroundStyle(Color.mutedText)
            Button("Dodaj adresu", systemImage: "plus") { sheet = .copy }.buttonStyle(.action(.outline))
            if options.isEmpty { empty("Još nema adresa.") }
            Rows(data: options) { option in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(option.email).font(.subheadline.weight(.medium)).lineLimit(1)
                        if let label = option.label?.filled { Text(label).font(.footnote).foregroundStyle(Color.mutedText) }
                    }
                    Spacer()
                    remove("Obriši adresu \(option.email)") { Task { await app.run("deleteCcBccOption", option.id) } }
                }
            }
        }
    }

    private func empty(_ text: String) -> some View {
        Text(text).font(.subheadline).foregroundStyle(Color.mutedText)
    }

    private func remove(_ label: String, action: @escaping () -> Void) -> some View {
        icon(label, "trash", action: action)
    }

    private func icon(_ label: String, _ symbol: String, action: @escaping () -> Void) -> some View {
        Button(label, systemImage: symbol, action: action)
            .labelStyle(.iconOnly).foregroundStyle(Color.mutedText).buttonStyle(.plain).frame(width: 40, height: 36).contentShape(.rect)
    }
}

private struct FollowUpCard: View {
    let settings: EmailSettings.FollowUp

    @State private var draft: EmailSettings.FollowUp

    init(settings: EmailSettings.FollowUp) {
        self.settings = settings
        _draft = State(initialValue: settings)
    }

    var body: some View {
        Card(title: "Podsetnici za follow up", symbol: "bell") {
            Text("Kad prođe zadati broj radnih dana od poslatog mejla, a odgovor nije evidentiran, kontakt se pojavljuje na strani Mejlovi i dobija status „Poslati follow up”. Petak, subota i nedelja se ne računaju jer se tada ne šalju mejlovi.")
                .font(.footnote).foregroundStyle(Color.mutedText)
            Toggle("Podsetnik za follow up", isOn: $draft.followUpEnabled)
            Stepper("Radnih dana posle mejla: **\(draft.followUpDays)**", value: $draft.followUpDays, in: 1...30).disabled(!draft.followUpEnabled)
            Divider().overlay(Color.line)
            Toggle("Podsetnik za poziv telefonom", isOn: $draft.callReminderEnabled)
            Text("Izlazi kad ni na follow up nije stigao odgovor. Nestaje čim se evidentira poziv.").font(.footnote).foregroundStyle(Color.mutedText)
            Stepper("Radnih dana posle follow up-a: **\(draft.callReminderDays)**", value: $draft.callReminderDays, in: 1...30).disabled(!draft.callReminderEnabled)
            if draft != settings {
                AsyncButton("Sačuvaj podešavanja") {
                    await AppModel.shared.run("updateFollowUpSettings", [
                        "followUpEnabled": draft.followUpEnabled, "followUpDays": draft.followUpDays,
                        "callReminderEnabled": draft.callReminderEnabled, "callReminderDays": draft.callReminderDays,
                    ] as [String: Any])
                }
                .buttonStyle(.action(.primary, wide: true))
            }
        }
        .font(.subheadline)
        .animation(.snappy, value: draft != settings)
    }
}

private struct CopyForm: View {
    @State private var email = ""
    @State private var label = ""

    var body: some View {
        FormSheet(title: "Dodaj adresu", confirm: "Dodaj", isDisabled: !email.contains("@")) {
            await AppModel.shared.run("addCcBccOption", email.trimmed, label.trimmed)
        } content: {
            TextField(String("ime@firma.rs"), text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
            TextField("Naziv (opciono), npr. Direktor", text: $label)
        }
        .presentationDetents([.medium])
    }
}

private struct AttachmentForm: View {
    private static let limit = 10 * 1024 * 1024

    let file: URL

    @State private var name = ""

    var body: some View {
        FormSheet(title: "Dodaj prilog", confirm: "Dodaj", action: upload) {
            LabeledContent("Fajl", value: file.lastPathComponent)
            TextField("Naziv u mejlu (opciono)", text: $name)
        }
        .presentationDetents([.medium])
    }

    /// Fajl ide pravo u skladište, preko potpisane adrese koju izda server
    private func upload() async -> Bool {
        struct Upload: Decodable { let uploadUrl: URL; let storagePath: String }
        do {
            let isScoped = file.startAccessingSecurityScopedResource()
            defer { if isScoped { file.stopAccessingSecurityScopedResource() } }
            let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            guard size <= Self.limit else { throw Failure(message: "Fajl je prevelik (najviše 10 MB).") }
            let data = try Data(contentsOf: file)
            let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
            let target = try await API.call(Upload.self, "createAttachmentUpload", file.lastPathComponent, data.count)

            let boundary = "crhub-\(UUID().uuidString)"
            // Navodnik ili nov red u imenu bi prekinuo zaglavlje
            let safeName = file.lastPathComponent.components(separatedBy: CharacterSet(charactersIn: "\"\r\n")).joined(separator: "_")
            var body = Data()
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"cacheControl\"\r\n\r\n3600\r\n".utf8))
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\"; filename=\"\(safeName)\"\r\nContent-Type: \(type)\r\n\r\n".utf8))
            body.append(data)
            body.append(Data("\r\n--\(boundary)--\r\n".utf8))
            var request = URLRequest(url: target.uploadUrl)
            request.httpMethod = "PUT"
            request.timeoutInterval = 180
            request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
            request.setValue("false", forHTTPHeaderField: "x-upsert")
            let (_, response) = try await URLSession.shared.upload(for: request, from: body)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            guard (200..<300).contains(status) else { throw Failure(message: "Otpremanje nije uspelo (HTTP \(status)).") }

            return await AppModel.shared.run("saveAttachmentTemplate", [
                "name": name.trimmed.filled ?? file.lastPathComponent, "storagePath": target.storagePath, "mimeType": type,
            ])
        } catch {
            Toast.show(error.localizedDescription, .error)
            return false
        }
    }
}

struct TemplateEditor: View {
    let template: EmailSettings.Template?
    let placeholders: [Placeholder]
    /// Šabloni koje tekst iz kampanje može da zameni, umesto da se pravi još jedan
    var existing: [TemplateName] = []

    /// Tekst je stigao iz kampanje, pa može da se sačuva i bez izmene
    private var isDraft = false
    private var suggestedName = ""

    @State private var target: Int?
    @State private var name: String
    @State private var subject: String
    @State private var editor: HTMLEditorModel
    @State private var isDiscarding = false
    @Environment(\.dismiss) private var dismiss

    init(template: EmailSettings.Template?, placeholders: [Placeholder]) {
        self.template = template
        self.placeholders = placeholders
        _name = State(initialValue: template?.name ?? "")
        _subject = State(initialValue: template?.subject ?? "")
        _editor = State(initialValue: HTMLEditorModel(HTMLText.html(template?.body ?? "")))
    }

    init(draft: EmailSettings.Template, placeholders: [Placeholder], existing: [TemplateName]) {
        self.init(template: nil, placeholders: placeholders)
        self.existing = existing
        isDraft = true
        suggestedName = draft.name
        _name = State(initialValue: draft.name)
        _subject = State(initialValue: draft.subject)
        _editor = State(initialValue: HTMLEditorModel(HTMLText.html(draft.body)))
    }

    /// Nacrt iz kampanje i dalje stoji u njoj, pa se pita samo za ono što je otkucano
    private var isEdited: Bool { isDraft ? editor.isDirty : isDirty }

    /// Ono što razume samo kampanja, a u običnom mejlu bi ostalo kako piše
    private var campaignOnly: [String] {
        var rest = subject + "\n" + HTMLText.plain(editor.html)
        var found: [String] = []
        let known = Set(placeholders.map(\.key) + ["postovani"])
        for match in rest.matches(of: /\{\{\s*([\p{L}\p{N}_]+)\s*(\|[^{}]*)?\}\}/)
        where match.output.2 != nil || !known.contains(match.output.1.lowercased()) {
            found.append(String(match.output.0))
        }
        rest = rest.replacing(/\{\{[^{}]*\}\}/, with: "")
        found += rest.matches(of: /\{[^{}]*\|[^{}]*\}/).map { String($0.output) }
        return found.reduce(into: []) { if !$0.contains($1) { $0.append($1) } }
    }

    private var isDirty: Bool {
        editor.isDirty || name != template?.name ?? "" || subject != template?.subject ?? ""
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if !editor.isFocused {
                    VStack(spacing: 0) {
                        if !existing.isEmpty {
                            LabeledContent("Sačuvaj kao") {
                                Picker("Sačuvaj kao", selection: $target) {
                                    Text("Novi šablon").tag(Int?.none)
                                    ForEach(existing) { Text("Zameni „\($0.name)”").tag(Int?.some($0.id)) }
                                }
                                .labelsHidden()
                            }
                            .padding(.vertical, 4)
                            Divider().overlay(Color.line)
                        }
                        TextField("Naziv šablona, npr. Prvi kontakt", text: $name).padding(.vertical, 12)
                        Divider().overlay(Color.line)
                        PlaceholderField(title: "Naslov mejla", text: $subject, placeholders: placeholders).padding(.vertical, 4)
                        Divider().overlay(Color.line)
                        let campaignOnly = campaignOnly
                        if !campaignOnly.isEmpty {
                            Note(
                                text: "Popunjava se samo u kampanjama, a u običnom mejlu ostaje ovako: " + campaignOnly.joined(separator: "  "),
                                tint: .amber, symbol: "exclamationmark.triangle"
                            )
                            .padding(.vertical, 10)
                            Divider().overlay(Color.line)
                        }
                    }
                    .padding(.horizontal, 16)
                    .transition(.move(edge: .top).combined(with: .opacity))
                }
                HTMLEditor(model: editor, placeholder: "{{oslovljavanje}}, …", placeholders: placeholders)
            }
            .animation(.snappy(duration: 0.28), value: editor.isFocused)
            .background(Color.page)
            .navigationTitle(template == nil ? "Novi šablon" : "Izmeni šablon")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetBar(
                    isDisabled: name.trimmed.isEmpty || subject.trimmed.isEmpty || editor.isEmpty || !(isDirty || isDraft),
                    cancel: { if isEdited { isDiscarding = true } else { dismiss() } }
                ) {
                    var input: [String: Any] = ["name": name.trimmed, "subject": subject.trimmed, "body": editor.html]
                    if let id = template?.id ?? target { input["id"] = id }
                    let ok = await AppModel.shared.run("saveEmailTemplate", input)
                    if ok { dismiss() }
                }
            }
            .confirmationDialog("Odbaciti izmene šablona?", isPresented: $isDiscarding, titleVisibility: .visible) {
                Button("Odbaci", role: .destructive) { dismiss() }
            } message: {
                Text("Šablon nije sačuvan. Ako zatvoriš, izmene su izgubljene.")
            }
        }
        .interactiveDismissDisabled(isEdited)
        .onChange(of: target) { name = existing.first { $0.id == target }?.name ?? suggestedName }
    }
}
