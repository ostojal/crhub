import SwiftUI

struct CampaignsView: View {
    private let app = AppModel.shared

    @State private var screen = Screen<CampaignsData>("kampanje")
    @State private var isAdding = false
    @State private var name = ""

    var body: some View {
        List {
            ForEach(screen.value?.campaigns ?? []) { campaign in
                NavigationLink(value: Route.campaign(campaign.id)) { row(campaign) }
                    .navigationLinkIndicatorVisibility(.hidden)
                    .plainRow()
            }
        }
        .pageList()
        .overlay {
            if let data = screen.value {
                if data.campaigns.isEmpty {
                    EmptyNote(
                        title: "Još nema kampanja", symbol: "megaphone",
                        text: "Napravi kampanju, napiši niz mejlova, dodaj leadove i izaberi naloge sa kojih se šalje."
                    )
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationTitle("Kampanje")
        .live(screen)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Uz kampanje", systemImage: "ellipsis") {
                    Button("Email nalozi", systemImage: "at") { app.push(.page(.accounts)) }
                    if app.isAdmin {
                        Button("Mejl šabloni", systemImage: "doc.text") { app.push(.page(.templates)) }
                    }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("Nova kampanja", systemImage: "plus") { isAdding = true }
            }
        }
        .alert("Nova kampanja", isPresented: $isAdding) {
            TextField("npr. Sponzori — prvi talas", text: $name)
            Button("Napravi") { Task { await create() } }.disabled(name.trimmed.isEmpty)
            Button("Odustani", role: .cancel) { name = "" }
        } message: {
            Text("Na projektu \(app.session?.project?.name ?? ""). Kreće kao nacrt, ništa se ne šalje dok je ne pokreneš.")
        }
    }

    private func row(_ campaign: CampaignsData.Item) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(campaign.name).font(.body.weight(.medium)).lineLimit(2)
                Spacer(minLength: 8)
                CampaignStatusBadge(status: campaign.status)
            }
            HStack(spacing: 18) {
                number("Leadovi", "\(campaign.leads)")
                number("Poslato", "\(campaign.sent)")
                if campaign.trackOpens { number("Otvoreno", Rate.text(campaign.opened, campaign.sent)) }
                number("Odgovori", "\(campaign.replied) (\(Rate.text(campaign.replied, campaign.leads)))")
            }
        }
    }

    private func number(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).font(.caption2).foregroundStyle(Color.mutedText)
            Text(value).font(.subheadline.weight(.medium)).monospacedDigit().lineLimit(1)
        }
    }

    private func create() async {
        struct Created: Decodable { let id: Int }
        do {
            let id = try await API.call(Created.self, "createCampaign", name.trimmed).id
            name = ""
            app.finished(nil)
            app.push(.campaign(id))
        } catch {
            Toast.show(error.localizedDescription, .error)
        }
    }
}

/// Procenat sa jednom decimalom, kao na sajtu
enum Rate {
    static func text(_ part: Int, _ whole: Int) -> String {
        guard whole > 0 else { return "—" }
        let tenths = Int((Double(part) / Double(whole) * 1000).rounded())
        return tenths % 10 == 0 ? "\(tenths / 10)%" : "\(tenths / 10),\(tenths % 10)%"
    }
}

// MARK: Kampanja

struct CampaignView: View {
    private enum Mode: String, CaseIterable, Identifiable {
        case overview, sequence, leads, settings

        var id: String { rawValue }
        var label: String {
            switch self {
            case .overview: "Pregled"
            case .sequence: "Niz"
            case .leads: "Leadovi"
            case .settings: "Podešavanja"
            }
        }
    }

    let id: Int
    private let app = AppModel.shared

    @State private var screen: Screen<CampaignOverviewData>
    @State private var mode: Mode
    /// Čeka da uđe u niz; posle toga je prazno, da se ne ponudi opet
    @State private var template: Int?
    @State private var isLaunching = false
    @State private var isDeleting = false
    @State private var isPausing = false
    @Environment(\.dismiss) private var dismiss

    init(id: Int, template: Int? = nil) {
        self.id = id
        _mode = State(initialValue: template == nil ? .overview : .sequence)
        _template = State(initialValue: template)
        _screen = State(initialValue: Screen("kampanja", ["id": "\(id)"]))
    }

    var body: some View {
        Group {
            switch mode {
            case .overview:
                if let data = screen.value {
                    CampaignOverview(data: data)
                } else {
                    LoadState(error: screen.error) { await screen.load() }
                }
            case .sequence: CampaignSequence(id: id, template: $template)
            case .leads: CampaignLeads(id: id)
            case .settings: CampaignSettings(id: id)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .safeAreaBar(edge: .top, spacing: 0) {
            Picker("Deo kampanje", selection: $mode) {
                ForEach(Mode.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
        .background(Color.page)
        .navigationTitle(screen.value?.name ?? "Kampanja")
        .navigationSubtitle(screen.value.map { CampaignStatusBadge.label($0.status) } ?? "")
        .live(screen)
        .toolbar {
            if let campaign = screen.value {
                ToolbarItem(placement: .topBarTrailing) {
                    if campaign.status == "active" {
                        Button("Pauziraj", systemImage: "pause.fill") { isPausing = true }
                    } else {
                        Button(campaign.status == "draft" ? "Pokreni" : "Nastavi", systemImage: "play.fill") {
                            isLaunching = true
                        }
                        .buttonStyle(.glassProminent)
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Radnje", systemImage: "ellipsis") {
                        Button("Dupliraj", systemImage: "doc.on.doc") { Task { await duplicate() } }
                        Button("Obriši", systemImage: "trash", role: .destructive) { isDeleting = true }
                            .disabled(campaign.status == "active")
                    }
                }
            }
        }
        .sheet(isPresented: $isLaunching) {
            LaunchSheet(id: id, isResume: screen.value?.status != "draft")
        }
        .confirmationDialog("Pauzirati kampanju?", isPresented: $isPausing, titleVisibility: .visible) {
            Button("Pauziraj") { Task { await app.run("setCampaignStatus", id, "paused") } }
        } message: {
            Text("Mejlovi se ne šalju dok je ponovo ne nastaviš.")
        }
        .confirmationDialog("Obrisati kampanju?", isPresented: $isDeleting, titleVisibility: .visible) {
            Button("Obriši", role: .destructive) {
                Task { if await app.run("deleteCampaign", id) { dismiss() } }
            }
        } message: {
            Text("Leadovi i niz se brišu, a poslati mejlovi ostaju u istoriji kontakata.")
        }
    }

    private func duplicate() async {
        struct Created: Decodable { let id: Int }
        do {
            let copy = try await API.call(Created.self, "duplicateCampaign", id).id
            app.finished("Kampanja je kopirana (bez leadova).")
            app.push(.campaign(copy))
        } catch {
            Toast.show(error.localizedDescription, .error)
        }
    }
}

// MARK: Pregled

private struct CampaignOverview: View {
    let data: CampaignOverviewData

    private let app = AppModel.shared

    private struct Totals {
        var sent = 0, opened = 0, clicked = 0, replied = 0, bounced = 0

        init(_ emails: some Sequence<CampaignOverviewData.Email>) {
            for email in emails {
                sent += 1
                if email.opened { opened += 1 }
                if email.clicked { clicked += 1 }
                if email.replied { replied += 1 }
                if email.bounced { bounced += 1 }
            }
        }
    }

    var body: some View {
        let overview = data.overview
        let all = Totals(overview.emails)
        let bounced = overview.leadCounts.first { $0.status == "bounced" }?.count ?? 0
        let calendar = calendar(overview.timeZone)

        CardScroll {
            if let window = data.window {
                Note(text: window, tint: .primary, symbol: "clock")
            }
            TileGrid {
                StatTile(label: "Leadovi", value: Format.number(overview.totalLeads), detail: "\(overview.contactedLeads) kontaktirano")
                StatTile(
                    label: "Poslato mejlova", value: Format.number(all.sent),
                    detail: "\(overview.emails.count { $0.sentAt.map(calendar.isDateInToday) ?? false }) danas"
                )
                if overview.trackOpens {
                    StatTile(label: "Otvoreno", value: Format.number(all.opened), detail: Rate.text(all.opened, all.sent))
                }
                if overview.trackClicks {
                    StatTile(label: "Klikovi", value: Format.number(all.clicked), detail: Rate.text(all.clicked, all.sent))
                }
                StatTile(
                    label: "Odgovorili", value: Format.number(overview.repliedLeads),
                    detail: "\(Rate.text(overview.repliedLeads, overview.contactedLeads)) kontaktiranih"
                )
                StatTile(label: "Neisporučeno", value: Format.number(bounced), detail: Rate.text(bounced, overview.contactedLeads))
            }

            if let forecast = overview.forecast { next(forecast, calendar) }

            Card(title: "Po koracima niza", symbol: "list.number") {
                ForEach(overview.steps, id: \.self) { step in
                    let emails = overview.emails.filter { $0.step == step.position }
                    stepRow("Korak \(step.position)", Totals(emails), isVariant: false)
                    if step.variants > 1 {
                        ForEach(0..<step.variants, id: \.self) { variant in
                            stepRow("Varijanta \(Variants.letter(variant))", Totals(emails.filter { $0.variant == variant }), isVariant: true)
                        }
                    }
                    if step != overview.steps.last { Divider().overlay(Color.line) }
                }
                if overview.steps.isEmpty { muted("Niz još nije napisan.") }
                if !overview.trackOpens {
                    Text("Praćenje otvaranja je isključeno (bolja isporučivost). Uključuje se u Podešavanjima.")
                        .font(.caption).foregroundStyle(Color.mutedText)
                }
            }

            Card(title: "Leadovi po statusu", symbol: "person.2") {
                let counts = LeadStatus.allCases.compactMap { status in
                    overview.leadCounts.first { $0.status == status.rawValue && $0.count > 0 }
                        .map { LabelCount(label: status.label, count: $0.count) }
                }
                if counts.isEmpty { muted("Još nema leadova.") } else { BarList(items: counts) }
            }

            Card(title: "Po nalogu", symbol: "at") {
                let accounts = Dictionary(grouping: overview.emails.filter { $0.accountId != nil }, by: { $0.accountId ?? 0 })
                if accounts.isEmpty { muted("Još ništa nije poslato.") }
                ForEach(accounts.keys.sorted(), id: \.self) { account in
                    let totals = Totals(accounts[account] ?? [])
                    LabeledContent(
                        overview.accounts.first { $0.id == account }?.email ?? "Nalog #\(account)",
                        value: "\(totals.sent) poslato · \(totals.replied) odg."
                    )
                    .font(.subheadline)
                }
            }

            Card(title: "Poslednji odgovori", symbol: "tray") {
                if overview.replies.isEmpty { muted("Još nema odgovora.") }
                Rows(data: overview.replies) { reply in
                    Button { app.push(.message(reply.id)) } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(reply.fromName?.filled ?? reply.fromEmail).font(.subheadline.weight(.medium)).lineLimit(1)
                                InboxKindBadge(kind: reply.kind)
                                Spacer(minLength: 4)
                                Text(Format.relative(reply.receivedAt)).font(.caption).foregroundStyle(Color.mutedText)
                            }
                            Text(reply.snippet?.filled ?? reply.subject ?? "")
                                .font(.footnote).foregroundStyle(Color.mutedText).lineLimit(2).multilineTextAlignment(.leading)
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func muted(_ text: String) -> some View {
        Text(text).font(.subheadline).foregroundStyle(Color.mutedText)
    }

    private func stepRow(_ title: String, _ totals: Totals, isVariant: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.subheadline.weight(isVariant ? .regular : .medium))
                .foregroundStyle(isVariant ? Color.mutedText : .primary)
            FlowLayout(spacing: 12) {
                small("poslato", "\(totals.sent)")
                if data.overview.trackOpens { small("otvoreno", "\(totals.opened) (\(Rate.text(totals.opened, totals.sent)))") }
                if data.overview.trackClicks { small("klikovi", "\(totals.clicked) (\(Rate.text(totals.clicked, totals.sent)))") }
                small("odgovori", "\(totals.replied) (\(Rate.text(totals.replied, totals.sent)))")
                small("neisporučeno", "\(totals.bounced)")
            }
        }
        .padding(.leading, isVariant ? 14 : 0)
    }

    private func small(_ label: String, _ value: String) -> some View {
        Text("\(Text(value).fontWeight(.medium)) \(Text(label).foregroundStyle(Color.mutedText))").font(.footnote).monospacedDigit()
    }

    private func next(_ forecast: CampaignOverviewData.Forecast, _ calendar: Calendar) -> some View {
        Card(title: "Sledeći mejlovi", symbol: "paperplane") {
            ForEach(Array(forecast.items.enumerated()), id: \.element) { index, item in
                if index > 0 { Divider().overlay(Color.line) }
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(Self.when(item.at, calendar)) · \(item.step == 1 ? "Prvi mejl" : "Follow up \(item.step - 1)")")
                        .font(.subheadline.weight(index == 0 ? .semibold : .regular))
                    Text([item.name, item.email].compactMap { $0?.filled }.joined(separator: ", ")).font(.footnote)
                    Text("sa \(item.accountEmail)").font(.caption).foregroundStyle(Color.mutedText)
                }
            }
            if let note = forecast.note { muted(note) }
            if !forecast.items.isEmpty {
                Text("Okvirno — razmak između mejlova je nasumičan, a nalozi koje dele druge kampanje mogu da pomere redosled.")
                    .font(.caption).foregroundStyle(Color.mutedText)
            }
        }
    }

    /// „Danas” se računa u zoni kampanje
    private func calendar(_ zone: String) -> Calendar {
        var calendar = Format.calendar
        calendar.timeZone = TimeZone(identifier: zone) ?? calendar.timeZone
        return calendar
    }

    private static func when(_ date: Date, _ calendar: Calendar) -> String {
        let minutes = Int((date.timeIntervalSinceNow / 60).rounded())
        if minutes <= 1 { return "Za manje od minuta" }
        if minutes < 60 { return "Za \(minutes) min" }
        let parts = calendar.dateComponents([.weekday, .day, .month, .hour, .minute], from: date)
        let time = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
        if calendar.isDateInToday(date) { return "Danas u \(time)" }
        if calendar.isDateInTomorrow(date) { return "Sutra u \(time)" }
        let days = ["", "Ned", "Pon", "Uto", "Sre", "Čet", "Pet", "Sub"]
        return "\(days[parts.weekday ?? 0]) \(parts.day ?? 0).\(parts.month ?? 0). u \(time)"
    }
}

enum Variants {
    static func letter(_ index: Int) -> String { String(Array("ABCDE")[min(max(index, 0), 4)]) }
}

// MARK: Pokretanje

private struct LaunchSheet: View {
    private struct Issue: Decodable, Hashable { let title: String; let detail: String?; let examples: [String]? }
    private struct Check: Decodable {
        struct Preflight: Decodable {
            let blockers: [Issue]
            let warnings: [Issue]
            let passed: [String]
            let activeLeads: Int
        }
        let preflight: Preflight
    }

    let id: Int
    let isResume: Bool

    private let app = AppModel.shared

    @State private var check: Check.Preflight?
    @State private var error: String?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let isBlocked = !(check?.blockers.isEmpty ?? true)
        NavigationStack {
            Group {
                if let check {
                    CardScroll {
                        Text(isBlocked
                            ? "Kampanja ne može da krene dok ne ispraviš greške."
                            : "Mejlove dobija \(Format.count(check.activeLeads, "lead", "leada", "leadova")), prvi u sledećem terminu slanja.")
                            .font(.headline)
                        issues("Mora da se ispravi", check.blockers, .red, "xmark.circle.fill")
                        issues("Proveri pre pokretanja", check.warnings, .amber, "exclamationmark.triangle.fill")
                        if !check.passed.isEmpty {
                            Card(title: "U redu") {
                                ForEach(check.passed, id: \.self) { item in
                                    Label {
                                        Text(item).font(.subheadline)
                                    } icon: {
                                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Tint.emerald.text)
                                    }
                                }
                            }
                        }
                        AsyncButton("Proveri ponovo", systemImage: "arrow.clockwise", action: load)
                            .buttonStyle(.action(.outline))
                    }
                } else if error != nil {
                    LoadState(error: error, retry: load)
                } else {
                    VStack(spacing: 14) {
                        ProgressView().controlSize(.large)
                        Text("Proveravam niz, kontakte i domene naloga…").font(.subheadline).foregroundStyle(Color.mutedText)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .background(Color.page)
            .navigationTitle(isResume ? "Nastavi kampanju" : "Pokreni kampanju")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetBar(
                    confirm: check.map { !$0.blockers.isEmpty || $0.warnings.isEmpty } ?? true
                        ? (isResume ? "Nastavi" : "Pokreni") : "Pokreni svejedno",
                    isDisabled: check == nil || isBlocked
                ) {
                    if await app.run("setCampaignStatus", id, "active") { dismiss() }
                }
            }
        }
        .task { await load() }
    }

    @ViewBuilder
    private func issues(_ title: String, _ issues: [Issue], _ tint: Tint, _ symbol: String) -> some View {
        if !issues.isEmpty {
            Text(title).font(.subheadline.weight(.semibold)).padding(.top, 4)
            ForEach(issues, id: \.self) { issue in
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: symbol).foregroundStyle(tint.text)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(issue.title).font(.subheadline.weight(.medium))
                        if let detail = issue.detail { Text(detail).font(.subheadline) }
                        if let examples = issue.examples, !examples.isEmpty {
                            Text("Na primer: \(examples.joined(separator: ", "))").font(.footnote).foregroundStyle(Color.mutedText)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .padding(12)
                .background(tint.base.opacity(0.1), in: .rect(cornerRadius: 14, style: .continuous))
                .overlay { RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(tint.base.opacity(0.35)) }
            }
        }
    }

    private func load() async {
        do {
            let fresh = try await API.call(Check.self, "checkCampaignLaunch", id).preflight
            withAnimation { check = fresh }
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }
}
