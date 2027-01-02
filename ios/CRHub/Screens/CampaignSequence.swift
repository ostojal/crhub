import SwiftUI

/// Niz mejlova: pregled koraka, a uređuje se u svom prozoru da nedovršen tekst
/// ne nestane prelaskom na drugi deo kampanje.
struct CampaignSequence: View {
    private struct Opening: Identifiable { let step: Int?; var id: Int { step ?? -1 } }

    let id: Int

    @State private var screen: Screen<SequenceData>
    @State private var opening: Opening?
    @State private var testing: TestTarget?

    init(id: Int) {
        self.id = id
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
                    Text("Follow up se šalje samo leadovima koji nisu odgovorili. Potpis naloga se dodaje automatski.")
                        .font(.footnote)
                        .foregroundStyle(Color.mutedText)
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .live(screen)
        .fullScreenCover(item: $opening) { opening in
            if let sequence = screen.value?.sequence {
                SequenceEditor(campaignId: id, sequence: sequence, step: opening.step)
            }
        }
        .sheet(item: $testing) { target in
            TestMailSheet(campaignId: id, target: target, accounts: screen.value?.sequence.accounts ?? [])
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
    private static let maxSteps = 10

    let campaignId: Int
    let sequence: SequenceData.Sequence

    private let app = AppModel.shared

    @State private var draft: SequenceDraft
    @State private var path: [UUID]
    @State private var isDiscarding = false
    @Environment(\.dismiss) private var dismiss

    init(campaignId: Int, sequence: SequenceData.Sequence, step: Int?) {
        self.campaignId = campaignId
        self.sequence = sequence
        let draft = SequenceDraft(sequence)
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
                    StepEditor(campaignId: campaignId, draft: draft, step: draft.steps[index], index: index, sequence: sequence, save: save)
                }
            }
            .toolbar {
                SheetBar(isDisabled: !draft.isDirty, cancel: { if draft.isDirty { isDiscarding = true } else { dismiss() } }) {
                    if await save() { dismiss() }
                }
            }
            .confirmationDialog("Odbaciti izmene niza?", isPresented: $isDiscarding, titleVisibility: .visible) {
                Button("Odbaci", role: .destructive) { dismiss() }
            }
        }
    }

    private func save() async -> Bool { await app.run("saveCampaignSequence", campaignId, draft.payload) }
}

private struct StepEditor: View {
    private static let maxVariants = 5

    let campaignId: Int
    let draft: SequenceDraft
    @Bindable var step: SequenceDraft.Step
    let index: Int
    let sequence: SequenceData.Sequence
    let save: () async -> Bool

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
            StepPreview(campaignId: campaignId, steps: draft.payload, step: index, variant: step.selected, textOnly: sequence.textOnly)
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
