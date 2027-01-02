import SwiftUI
import UniformTypeIdentifiers

/// Mejl šabloni, prilozi, CC/BCC adrese i podsetnici
struct EmailSettingsView: View {
    fileprivate enum Sheet: Identifiable {
        case template(EmailSettings.Template?), copy, attachment(URL)

        var id: String {
            switch self {
            case .template(let template): "template\(template?.id ?? 0)"
            case .copy: "copy"
            case .attachment(let url): url.absoluteString
            }
        }
    }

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
            Text("U naslovu i telu možeš da koristiš polja kao {{ime}}, {{oslovljavanje}} („Poštovani Predraže”) ili {{firma}}. Pri izboru šablona se zamenjuju podacima kontakta.")
                .font(.footnote).foregroundStyle(Color.mutedText)
            Button("Dodaj šablon", systemImage: "plus") { sheet = .template(nil) }.buttonStyle(.action(.primary))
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
        Button(label, systemImage: "trash", action: action)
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
            TextField("ime@firma.rs", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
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
            guard size <= Self.limit else { throw API.Failure(message: "Fajl je prevelik (najviše 10 MB).") }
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
            guard (200..<300).contains(status) else { throw API.Failure(message: "Otpremanje nije uspelo (HTTP \(status)).") }

            return await AppModel.shared.run("saveAttachmentTemplate", [
                "name": name.trimmed.filled ?? file.lastPathComponent, "storagePath": target.storagePath, "mimeType": type,
            ])
        } catch {
            Toast.show(error.localizedDescription, .error)
            return false
        }
    }
}

private struct TemplateEditor: View {
    let template: EmailSettings.Template?
    let placeholders: [Placeholder]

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

    private var isDirty: Bool {
        editor.isDirty || name != template?.name ?? "" || subject != template?.subject ?? ""
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if !editor.isFocused {
                    VStack(spacing: 0) {
                        TextField("Naziv šablona, npr. Prvi kontakt", text: $name).padding(.vertical, 12)
                        Divider().overlay(Color.line)
                        PlaceholderField(title: "Naslov mejla", text: $subject, placeholders: placeholders).padding(.vertical, 4)
                        Divider().overlay(Color.line)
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
                    isDisabled: name.trimmed.isEmpty || subject.trimmed.isEmpty || editor.isEmpty || !isDirty,
                    cancel: { if isDirty { isDiscarding = true } else { dismiss() } }
                ) {
                    var input: [String: Any] = ["name": name.trimmed, "subject": subject.trimmed, "body": editor.html]
                    if let template { input["id"] = template.id }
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
        .interactiveDismissDisabled(isDirty)
    }
}
