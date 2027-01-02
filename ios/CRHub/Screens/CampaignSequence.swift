import SwiftUI

/// Niz mejlova: pregled koraka, a uređuje se u svom prozoru da nedovršen tekst
/// ne nestane prelaskom na drugi deo kampanje.
struct CampaignSequence: View {
    private struct Opening: Identifiable {
        let step: Int?
        var template: EmailSettings.Template?
        var id: Int { step ?? -1 }
    }

    let id: Int
    @Binding var template: Int?

    private let app = AppModel.shared

    @State private var screen: Screen<SequenceData>
    @State private var opening: Opening?
    @State private var testing: TestTarget?

    init(id: Int, template: Binding<Int?>) {
        self.id = id
        _template = template
        _screen = State(initialValue: Screen("kampanja", ["id": "\(id)", "tab": "sekvenca"]))
    }

    var body: some View {
        Group {
            if let sequence = screen.value?.sequence {
                CardScroll {
                    ForEach(Array(sequence.steps.enumerated()), id: \.offset) { index, step in
                        if index > 0 {
                            Label("Čeka \(Format.count(step.delayDays, "dan", "dana", "dana")), ako nema odgovora", systemImage: "arrow.down")
                                .font(.footnote)
                                .foregroundStyle(Color.mutedText)
                                .frame(maxWidth: .infinity)
                        }
                        card(index, step, sequence)
                    }
                    Button(sequence.steps.allSatisfy { $0.variants.allSatisfy { $0.body.isEmpty } } ? "Napiši niz" : "Uredi niz", systemImage: "square.and.pencil") {
                        opening = Opening(step: nil)
                    }
                    .buttonStyle(.action(.primary, wide: true))
                    if app.isAdmin {
                        Button("Mejl šabloni", systemImage: "doc.text") { app.push(.page(.templates)) }
                            .buttonStyle(.action(.outline, wide: true))
                    }
                    Text("Follow up se šalje samo leadovima koji nisu odgovorili. Potpis naloga se dodaje automatski.")
                        .font(.footnote)
                        .foregroundStyle(Color.mutedText)
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .live(screen)
        .onAppear(perform: openTemplate)
        .fullScreenCover(item: $opening) { opening in
            if let data = screen.value {
                SequenceEditor(data: data, step: opening.step, template: opening.template) { await screen.load() }
            }
        }
        .sheet(item: $testing) { target in
            TestMailSheet(campaignId: id, target: target, accounts: screen.value?.sequence.accounts ?? [])
        }
    }

    /// Stiglo se sa strane Mejl šabloni: niz se otvara sa šablonom
    private func openTemplate() {
        guard let id = template else { return }
        template = nil
        Task {
            // Dok se prozor sa spiskom kampanja zatvara, drugi ne može da se otvori
            async let pause: Void? = try? Task.sleep(for: .milliseconds(700))
            // Niz iz keša je možda star, a čuvanje bi pregazilo novije izmene.
            // Ekran se već učitava, pa se to sačeka umesto da se traži još jednom.
            while screen.loadedAt == nil, screen.error == nil {
                if screen.isLoading { try? await Task.sleep(for: .milliseconds(50)) } else { await screen.load() }
            }
            guard screen.error == nil, let template = await CampaignTemplate.load(id) else { return }
            _ = await pause
            opening = Opening(step: nil, template: template)
        }
    }

    private func card(_ index: Int, _ step: SequenceData.Step, _ sequence: SequenceData.Sequence) -> some View {
        Card {
            Button { opening = Opening(step: index) } label: {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text(index == 0 ? "Korak 1 — prvi mejl" : "Korak \(index + 1) — follow up").font(.headline)
                        Spacer()
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.mutedText)
                    }
                    let first = step.variants.first
                    Text(index > 0 && step.sameThread ? "Odgovor u istoj niti" : first?.subject.filled ?? "Bez naslova")
                        .font(.subheadline.weight(.medium))
                    Text(HTMLText.plain(first?.body ?? "").filled ?? "Tekst još nije napisan.")
                        .font(.subheadline).foregroundStyle(Color.mutedText).lineLimit(3)
                    if step.variants.count > 1 {
                        Badge(text: "A/B: \(step.variants.count) varijante", look: .tint(.violet))
                    }
                }
                .multilineTextAlignment(.leading)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            Button("Probni mejl", systemImage: "paperplane") { testing = TestTarget(step: index, variants: step.variants.count) }
                .buttonStyle(.action(.outline))
        }
    }
}

/// Ceo šablon stiže tek kad se izabere, jer može da nosi slike
@MainActor
enum CampaignTemplate {
    private struct Response: Decodable { let template: EmailSettings.Template }

    static func load(_ id: Int) async -> EmailSettings.Template? {
        do {
            return try await API.call(Response.self, "getTemplateForCampaign", id).template
        } catch is CancellationError {
            return nil
        } catch {
            Toast.show(error.localizedDescription, .error)
            return nil
        }
    }
}

extension HTMLText {
    /// Tekst bez oznaka, za kratak prikaz na spisku
    static func plain(_ html: String) -> String {
        html.replacingOccurrences(of: "<(br|/p|/div|/li)[^>]*>", with: " ", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "<[^>]*>", with: "", options: .regularExpression)
            .replacingOccurrences(of: "&nbsp;", with: " ")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&quot;", with: "\"")
            .replacingOccurrences(of: "&#39;", with: "'")
            .replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
            .trimmed
    }
}

// MARK: Nacrt

@MainActor
@Observable
final class SequenceDraft {
    @MainActor
    @Observable
    final class Step: Identifiable {
        let id = UUID()
        var delayDays: Int
        var sameThread: Bool
        var variants: [Variant]
        var selected = 0

        init(delayDays: Int, sameThread: Bool, variants: [Variant]) {
            self.delayDays = delayDays
            self.sameThread = sameThread
            self.variants = variants
        }

        var current: Variant { variants[min(selected, variants.count - 1)] }
    }

    @MainActor
    @Observable
    final class Variant: Identifiable {
        let id = UUID()
        var subject: String
        let editor: HTMLEditorModel

        init(subject: String, body: String) {
            self.subject = subject
            editor = HTMLEditorModel(body)
        }

        convenience init(_ template: EmailSettings.Template) {
            self.init(subject: template.subject, body: HTMLText.html(template.body))
        }
    }

    var steps: [Step]
    private var saved = ""

    init(_ sequence: SequenceData.Sequence) {
        steps = sequence.steps.map { step in
            Step(
                delayDays: step.delayDays, sameThread: step.sameThread,
                variants: step.variants.map { Variant(subject: $0.subject, body: HTMLText.html($0.body)) }
            )
        }
        if steps.isEmpty { steps = [Step(delayDays: 0, sameThread: false, variants: [Variant(subject: "", body: "")])] }
        saved = shape
    }

    /// Sve osim tekstova, koji sami znaju da li su menjani
    private var shape: String {
        steps.map { step in
            "\(step.id)|\(step.delayDays)|\(step.sameThread)|" + step.variants.map { "\($0.id):\($0.subject)" }.joined(separator: "|")
        }
        .joined(separator: "\n")
    }

    /// U nizu još ništa ne piše
    var isBlank: Bool {
        steps.count == 1 && steps[0].variants.allSatisfy { $0.subject.trimmed.isEmpty && $0.editor.isEmpty }
    }

    var isDirty: Bool { shape != saved || steps.contains { $0.variants.contains { $0.editor.isDirty } } }

    var payload: [[String: Any]] {
        steps.map { step in
            [
                "delayDays": step.delayDays, "sameThread": step.sameThread,
                "variants": step.variants.map { ["subject": $0.subject, "body": $0.editor.html] },
            ]
        }
    }
}

// MARK: Uređivanje

private struct SequenceEditor: View {
    static let maxSteps = 10

    let data: SequenceData
    /// Spisak šablona posle izmene
    let reload: () async -> Void

    private let app = AppModel.shared

    @State private var draft: SequenceDraft
    @State private var path: [UUID]
    @State private var isDiscarding = false
    /// Šablon za koji se bira mesto u nizu
    @State private var placing: EmailSettings.Template?
    @Environment(\.dismiss) private var dismiss

    init(data: SequenceData, step: Int?, template: EmailSettings.Template?, reload: @escaping () async -> Void) {
        self.data = data
        self.reload = reload
        let draft = SequenceDraft(data.sequence)
        var step = step
        if let template {
            if draft.isBlank {
                draft.steps[0].variants = [.init(template)]
                step = 0
            } else {
                _placing = State(initialValue: template)
            }
        }
        _draft = State(initialValue: draft)
        _path = State(initialValue: step.flatMap { draft.steps[safe: $0]?.id }.map { [$0] } ?? [])
    }

    var body: some View {
        NavigationStack(path: $path) {
            PageForm {
                Section {
                    ForEach(Array(draft.steps.enumerated()), id: \.element.id) { index, step in
                        NavigationLink(value: step.id) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(index == 0 ? "Korak 1 — prvi mejl" : "Korak \(index + 1) — posle \(Format.count(step.delayDays, "dan", "dana", "dana"))")
                                    .font(.subheadline.weight(.semibold))
                                Text(index > 0 && step.sameThread ? "Odgovor u istoj niti" : step.variants.first?.subject.filled ?? "Bez naslova")
                                    .font(.subheadline).lineLimit(1)
                                Text(HTMLText.plain(step.variants.first?.editor.html ?? "").filled ?? "Tekst još nije napisan.")
                                    .font(.footnote).foregroundStyle(Color.mutedText).lineLimit(2)
                            }
                        }
                        .deleteDisabled(index == 0)
                    }
                    .onDelete { draft.steps.remove(atOffsets: $0) }
                    Button("Dodaj follow up", systemImage: "plus") {
                        let step = SequenceDraft.Step(delayDays: 3, sameThread: true, variants: [.init(subject: "", body: "")])
                        draft.steps.append(step)
                        path = [step.id]
                    }
                    .disabled(draft.steps.count >= Self.maxSteps)
                } footer: {
                    let days = draft.steps.dropFirst().reduce(0) { $0 + $1.delayDays }
                    Text("\(Format.count(draft.steps.count, "korak", "koraka", "koraka")) · ceo niz traje oko \(Format.count(days, "dan", "dana", "dana"))")
                }
                Section("Personalizacija") {
                    Text("Otkucaj {{ u naslovu ili tekstu i izaberi polje. Za obraćanje po padežu: {{oslovljavanje}} → „Poštovani Predraže” / „Poštovana Ljubice”.")
                    Text("Rezervna vrednost kad je polje prazno: {{ime_vokativ | kolega}}")
                    Text("Nasumična varijacija: {Zdravo|Pozdrav|Dobar dan}")
                }
                .font(.footnote)
                .foregroundStyle(Color.mutedText)
            }
            .navigationTitle("Niz mejlova")
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: UUID.self) { id in
                if let index = draft.steps.firstIndex(where: { $0.id == id }) {
                    StepEditor(data: data, draft: draft, step: draft.steps[index], index: index, save: save, reload: reload)
                }
            }
            .toolbar {
                SheetBar(isDisabled: !draft.isDirty, cancel: { if draft.isDirty { isDiscarding = true } else { dismiss() } }) {
                    if await save() { dismiss() }
                }
            }
            .sheet(item: $placing) { template in
                PlacementSheet(template: template, draft: draft) { path = [$0] }
            }
            .confirmationDialog("Odbaciti izmene niza?", isPresented: $isDiscarding, titleVisibility: .visible) {
                Button("Odbaci", role: .destructive) { dismiss() }
            }
        }
    }

    private func save() async -> Bool { await app.run("saveCampaignSequence", data.id, draft.payload) }
}

/// Gde ide šablon u nizu koji već ima tekst
private struct PlacementSheet: View {
    let template: EmailSettings.Template
    let draft: SequenceDraft
    /// Otvara korak u koji je šablon ušao
    let done: (UUID) -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            PageForm {
                Section {
                    Button("Novi follow up na kraju niza", systemImage: "plus") {
                        let step = SequenceDraft.Step(delayDays: 3, sameThread: true, variants: [.init(template)])
                        draft.steps.append(step)
                        finish(step)
                    }
                    .disabled(draft.steps.count >= SequenceEditor.maxSteps)
                } footer: {
                    Text("Izmena važi tek kad sačuvaš niz, pa možeš prvo da je pregledaš.")
                }
                ForEach(Array(draft.steps.enumerated()), id: \.element.id) { index, step in
                    Section {
                        Button("Dodaj kao A/B varijantu", systemImage: "square.split.2x1") {
                            step.variants.append(.init(template))
                            finish(step)
                        }
                        .disabled(step.variants.count >= StepEditor.maxVariants)
                        // Kod više varijanti ne zna se koju, pa se menja u koraku
                        if step.variants.count == 1 {
                            Button("Zameni tekst", systemImage: "arrow.triangle.2.circlepath") {
                                step.variants = [.init(template)]
                                finish(step)
                            }
                        }
                    } header: {
                        Text("Korak \(index + 1) · " + (index > 0 && step.sameThread ? "odgovor u istoj niti" : step.variants.first?.subject.filled ?? "bez naslova"))
                            .lineLimit(1)
                            .textCase(nil)
                    }
                }
            }
            .navigationTitle("Gde ide „\(template.name)”?")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
        }
        .presentationDetents([.medium, .large])
    }

    private func finish(_ step: SequenceDraft.Step) {
        step.selected = step.variants.count - 1
        dismiss()
        done(step.id)
    }
}

private struct StepEditor: View {
    static let maxVariants = 5

    private enum TemplateSheet: Identifiable {
        case save(EmailSettings.Template), manage
        var id: Bool { if case .manage = self { true } else { false } }
    }

    let data: SequenceData
    let draft: SequenceDraft
    @Bindable var step: SequenceDraft.Step
    let index: Int
    let save: () async -> Bool
    let reload: () async -> Void

    private var sequence: SequenceData.Sequence { data.sequence }

    @State private var templateSheet: TemplateSheet?
    @State private var replacement: TemplateName?
    @State private var isPreviewing = false
    @State private var isRemovingStep = false
    @State private var isRemovingVariant = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let variant = step.current
        VStack(spacing: 0) {
            if !variant.editor.isFocused {
                VStack(alignment: .leading, spacing: 0) {
                    if index > 0 {
                        Stepper(value: $step.delayDays, in: 0...365) {
                            Text("Čekaj **\(Format.count(step.delayDays, "dan", "dana", "dana"))** bez odgovora")
                        }
                        .padding(.vertical, 8)
                        Divider().overlay(Color.line)
                        Toggle("Odgovor u istoj niti („Re: …”)", isOn: $step.sameThread).padding(.vertical, 8)
                        Divider().overlay(Color.line)
                    }
                    variants.padding(.vertical, 8).padding(.horizontal, -16)
                    Divider().overlay(Color.line)
                    if index == 0 || !step.sameThread { SubjectField(variant: variant, placeholders: sequence.placeholders) }
                }
                .font(.subheadline)
                .padding(.horizontal, 16)
                .transition(.move(edge: .top).combined(with: .opacity))
                Divider().overlay(Color.line)
            }
            HTMLEditor(
                model: variant.editor,
                placeholder: index == 0
                    ? "{{oslovljavanje}}, …"
                    : "{{oslovljavanje}}, samo da proverim da li ste videli moju prethodnu poruku…",
                placeholders: sequence.placeholders
            )
            .id(variant.id)
        }
        .animation(.snappy(duration: 0.28), value: variant.editor.isFocused)
        .background(Color.page)
        .navigationTitle(index == 0 ? "Prvi mejl" : "Follow up \(index)")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Pregled", systemImage: "eye") {
                    variant.editor.blur()
                    isPreviewing = true
                }
            }
            ToolbarItem(placement: .topBarTrailing) { templates }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Još", systemImage: "ellipsis") {
                    AsyncButton("Sačuvaj niz", systemImage: "checkmark") { _ = await save() }
                    if step.variants.count < Self.maxVariants {
                        Button("Dodaj A/B varijantu", systemImage: "plus", action: addVariant)
                    }
                    if step.variants.count > 1 {
                        Button("Ukloni varijantu \(Variants.letter(step.selected))", systemImage: "minus", role: .destructive) {
                            isRemovingVariant = true
                        }
                    }
                    if index > 0 { Button("Ukloni korak", systemImage: "trash", role: .destructive) { isRemovingStep = true } }
                }
            }
        }
        .sheet(isPresented: $isPreviewing) {
            StepPreview(campaignId: data.id, steps: draft.payload, step: index, variant: step.selected, textOnly: sequence.textOnly)
        }
        .sheet(item: $templateSheet) { sheet in
            switch sheet {
            case .save(let draft):
                TemplateEditor(draft: draft, placeholders: sequence.templatePlaceholders, existing: sequence.templates)
                    .onDisappear { Task { await reload() } }
            case .manage:
                NavigationStack {
                    EmailSettingsView(linksToCampaigns: false)
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar { CloseButton() }
                }
                .onDisappear { Task { await reload() } }
            }
        }
        .confirmationDialog(
            "Zameniti tekst koraka?",
            isPresented: Binding { replacement != nil } set: { if !$0 { replacement = nil } }, titleVisibility: .visible, presenting: replacement
        ) { template in
            Button("Zameni šablonom „\(template.name)”", role: .destructive) { insert(template.id) }
        } message: { _ in
            Text("Šablon menja naslov i tekst koji su sada u ovom koraku.")
        }
        .confirmationDialog("Ukloniti korak \(index + 1)?", isPresented: $isRemovingStep, titleVisibility: .visible) {
            Button("Ukloni", role: .destructive) {
                let id = step.id
                dismiss()
                draft.steps.removeAll { $0.id == id }
            }
        }
        .confirmationDialog("Ukloniti varijantu \(Variants.letter(step.selected))?", isPresented: $isRemovingVariant, titleVisibility: .visible) {
            Button("Ukloni", role: .destructive) {
                let removed = min(step.selected, step.variants.count - 1)
                step.selected = 0
                step.variants.remove(at: removed)
            }
        }
    }

    private var variants: some View {
        PillRow {
            ForEach(step.variants.indices, id: \.self) { position in
                FilterPill(title: "Varijanta \(Variants.letter(position))", isOn: step.selected == position) { step.selected = position }
            }
            if step.variants.count < Self.maxVariants { FilterPill(title: "+ A/B", isOn: false, action: addVariant) }
        }
    }

    /// Isti šabloni kao na strani Mejl šabloni; uređuje ih samo admin
    private var templates: some View {
        let variant = step.current
        return Menu("Šabloni", systemImage: "doc.text") {
            Section("Ubaci u ovaj korak") {
                if sequence.templates.isEmpty { Button("Još nema šablona") {}.disabled(true) }
                ForEach(sequence.templates) { template in
                    Button {
                        if variant.editor.isEmpty { insert(template.id) } else { replacement = template }
                    } label: {
                        Text(template.name)
                        Text(template.subject)
                    }
                }
            }
            if AppModel.shared.isAdmin {
                Section {
                    Button("Sačuvaj korak kao šablon", systemImage: "square.and.arrow.down") {
                        variant.editor.blur()
                        templateSheet = .save(EmailSettings.Template(
                            id: 0, name: "\(data.name) — korak \(index + 1)",
                            // Odgovor u istoj niti nema svoj naslov
                            subject: variant.subject.filled ?? draft.steps.first?.variants.first?.subject ?? "",
                            body: variant.editor.html
                        ))
                    }
                    .disabled(variant.editor.isEmpty)
                    Button("Uredi šablone", systemImage: "pencil") { templateSheet = .manage }
                }
            }
        }
    }

    private func insert(_ id: Int) {
        let target = step.current.id
        Task {
            guard
                let template = await CampaignTemplate.load(id),
                let position = step.variants.firstIndex(where: { $0.id == target })
            else { return }
            step.variants[position] = .init(template)
        }
    }

    /// Nova varijanta kreće kao kopija prve: lakše je menjati nego pisati ispočetka
    private func addVariant() {
        let base = step.variants.first
        step.variants.append(.init(subject: base?.subject ?? "", body: base?.editor.html ?? ""))
        step.selected = step.variants.count - 1
    }
}

private struct SubjectField: View {
    @Bindable var variant: SequenceDraft.Variant
    let placeholders: [Placeholder]

    var body: some View {
        PlaceholderField(title: "Naslov", text: $variant.subject, placeholders: placeholders).padding(.vertical, 6)
    }
}

/// Jednoredno polje u koje može da se ubaci polje kontakta
struct PlaceholderField: View {
    let title: String
    @Binding var text: String
    let placeholders: [Placeholder]

    var body: some View {
        HStack(spacing: 8) {
            TextField(title, text: $text, axis: .vertical).lineLimit(1...3)
            Menu {
                ForEach(placeholders) { item in
                    Button { insert(item.key) } label: {
                        Text(item.label)
                        if let example = item.example?.filled { Text(example) }
                    }
                }
            } label: {
                Image(systemName: "curlybraces").frame(width: 36, height: 36).contentShape(.rect)
            }
            .accessibilityLabel("Ubaci polje u \(title.lowercased())")
        }
    }

    private func insert(_ key: String) {
        // Započeto „{{” se dovršava umesto da ostane višak
        if let start = text.range(of: "{{", options: .backwards), !text[start.upperBound...].contains("}}") {
            text.removeSubrange(start.lowerBound...)
        }
        text += "{{\(key)}}"
    }
}

// MARK: Pregled i proba

private struct StepPreview: View {
    private struct Rendered: Decodable {
        let subject: String
        let html: String
        let text: String
        let sampleEmail: String?
    }

    let campaignId: Int
    let steps: [[String: Any]]
    let step: Int
    let variant: Int
    let textOnly: Bool

    @State private var rendered: Rendered?
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Group {
                if let rendered {
                    CardScroll {
                        Text(rendered.sampleEmail.map { "Kako mejl izgleda za \($0). Nasumične varijacije se biraju za svakog leada." }
                            ?? "Primer sa izmišljenim kontaktom (kampanja još nema leadove).")
                            .font(.footnote).foregroundStyle(Color.mutedText)
                        Card {
                            Text(rendered.subject.filled ?? "(bez naslova)").font(.headline)
                            Divider().overlay(Color.line)
                            if textOnly {
                                Text(rendered.text).font(.callout).textSelection(.enabled)
                            } else {
                                HTMLView(html: rendered.html)
                            }
                        }
                        if textOnly {
                            Note(text: "Kampanja šalje čist tekst, pa primalac ne vidi slike, boje ni formatiranje — ni u potpisu. To se isključuje u podešavanjima kampanje.")
                        }
                    }
                } else {
                    LoadState(error: error, retry: load)
                }
            }
            .background(Color.page)
            .navigationTitle("Pregled — korak \(step + 1)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
        }
        .task { await load() }
    }

    private func load() async {
        do {
            rendered = try await API.call(Rendered.self, "iosPreviewStep", campaignId, steps, step, variant)
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct TestTarget: Identifiable {
    let step: Int
    let variants: Int
    var id: Int { step }
}

private struct TestMailSheet: View {
    let campaignId: Int
    let target: TestTarget
    let accounts: [Mailbox]

    @State private var account: Int?
    @State private var variant = 0
    @State private var to = ""

    var body: some View {
        FormSheet(title: "Probni mejl — korak \(target.step + 1)", confirm: "Pošalji", isDisabled: (account ?? accounts.first?.id) == nil) {
            guard let account = account ?? accounts.first?.id else { return false }
            return await AppModel.shared.run("sendCampaignTestEmail", campaignId, [
                "position": target.step + 1, "variant": variant, "to": to.trimmed, "accountId": account,
            ] as [String: Any])
        } content: {
            Section {
                if accounts.isEmpty {
                    Text("Prvo poveži nalog u Email nalozima.")
                } else {
                    Picker("Sa naloga", selection: Binding { account ?? accounts.first?.id } set: { account = $0 }) {
                        ForEach(accounts) { Text($0.email).tag(Optional($0.id)) }
                    }
                    if target.variants > 1 {
                        Picker("Varijanta", selection: $variant) {
                            ForEach(0..<target.variants, id: \.self) { Text(Variants.letter($0)).tag($0) }
                        }
                    }
                    TextField("Primalac (prazno = tvoj nalog)", text: $to)
                        .keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                }
            } footer: {
                Text("Šalje se sačuvana verzija koraka, sa podacima prvog leada.")
            }
        }
        .presentationDetents([.medium, .large])
    }
}
