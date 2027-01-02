import SwiftUI

struct CampaignLeads: View {
    fileprivate enum Sheet: Identifiable {
        case contacts, importing
        case term(TermTarget)
        case salutation(LeadsPage.Lead)

        var id: String {
            switch self {
            case .contacts: "contacts"
            case .importing: "importing"
            case .term(let target): "term\(target.ids.count)-\(target.ids.first ?? 0)"
            case .salutation(let lead): "salutation\(lead.id)"
            }
        }
    }

    let id: Int
    private let app = AppModel.shared

    @State private var screen: PagedScreen<LeadsPage>
    @State private var term = ""
    @State private var status: LeadStatus?
    @State private var editMode = EditMode.inactive
    @State private var selection = Set<Int>()
    @State private var sheet: Sheet?
    @State private var removing: [Int] = []

    init(id: Int) {
        self.id = id
        _screen = State(initialValue: PagedScreen("kampanja", ["id": "\(id)", "tab": "leadovi"]))
    }

    var body: some View {
        List(selection: $selection) {
            if let info = screen.info?.leads {
                HStack(spacing: 8) {
                    Button("Dodaj iz kontakata", systemImage: "person.badge.plus") { sheet = .contacts }
                        .buttonStyle(.action(.primary, wide: true))
                    Button("Uvezi CSV", systemImage: "square.and.arrow.down") { sheet = .importing }
                        .buttonStyle(.action(.outline, wide: true))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 6)
                .barRow()
                .selectionDisabled()
                filters(info).barRow().selectionDisabled()
            }
            ForEach(screen.items ?? []) { lead in
                row(lead).plainRow().tag(lead.id)
            }
            MoreRow(screen: screen).selectionDisabled()
        }
        .pageList()
        .environment(\.editMode, $editMode)
        .overlay {
            if let items = screen.items {
                if items.isEmpty {
                    EmptyNote(
                        title: "Nema leadova", symbol: "person.2",
                        text: status == nil && term.isEmpty ? "Dodaj ih iz kontakata ili uvezi CSV." : "Promeni pretragu ili filter."
                    )
                    .allowsHitTesting(false)
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .searchable(text: $term, prompt: "Pretraga po mejlu")
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .toolbar { toolbar }
        .toolbar(editMode.isEditing ? .hidden : .automatic, for: .tabBar)
        .live(screen)
        .task(id: query) {
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            await screen.show(query)
        }
        .sheet(item: $sheet) { item in
            switch item {
            case .contacts: AddContactsSheet(campaignId: id)
            case .importing: ImportView(target: .campaign(id))
            case .salutation(let lead): SalutationSheet(lead: lead)
            case .term(let target):
                if let info = screen.info?.leads { TermSheet(campaignId: id, target: target, info: info, done: stopSelecting) }
            }
        }
        .confirmationDialog(
            "Ukloniti \(Format.count(removing.count, "lead", "leada", "leadova"))?",
            isPresented: Binding { !removing.isEmpty } set: { if !$0 { removing = [] } }, titleVisibility: .visible
        ) {
            Button("Ukloni", role: .destructive) { [removing] in update(removing, "remove") }
        } message: {
            Text("Leadovi se uklanjaju iz kampanje i više im se ništa ne šalje. Kontakti u CRM-u i već poslati mejlovi ostaju.")
        }
    }

    private var query: [String: String?] {
        ["id": "\(id)", "tab": "leadovi", "status": status?.rawValue, "q": term.trimmed.filled]
    }

    private func filters(_ info: LeadsPage.Leads) -> some View {
        PillRow {
            FilterPill(title: "Svi", count: info.counts.reduce(0) { $0 + $1.count }, isOn: status == nil) { status = nil }
            ForEach(LeadStatus.allCases) { item in
                let count = info.counts.first { $0.status == item.rawValue }?.count ?? 0
                if count > 0 || status == item {
                    FilterPill(title: item.label, count: count, isOn: status == item) { status = item }
                }
            }
        }
    }

    private func stopSelecting() {
        withAnimation {
            editMode = .inactive
            selection = []
        }
    }

    // MARK: Red

    private func row(_ lead: LeadsPage.Lead) -> some View {
        let info = screen.info?.leads
        let steps = info?.stepCount ?? 0
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(lead.name?.filled ?? lead.email).font(.body.weight(.medium)).lineLimit(1)
                Spacer(minLength: 8)
                LeadStatusBadge(status: lead.status)
            }
            Text([lead.name?.filled == nil ? nil : lead.email, lead.company].compactMap { $0?.filled }.joined(separator: " · "))
                .font(.footnote).foregroundStyle(Color.mutedText).lineLimit(1)
            FlowLayout(spacing: 12) {
                Label("\(lead.status == "completed" ? steps : max(0, lead.nextStep - 1))/\(steps)", systemImage: "paperplane")
                Label(nextSend(lead), systemImage: lead.hasTerm ? "calendar.badge.clock" : "clock")
                    .foregroundStyle(lead.hasTerm ? Color.accentColor : .mutedText)
                Label(lead.salutation, systemImage: "quote.opening")
            }
            .labelStyle(.inline)
            .font(.caption)
            .monospacedDigit()
            .foregroundStyle(Color.mutedText)
            if let account = lead.account { Text("sa \(account)").font(.caption).foregroundStyle(Color.mutedText) }
            if let error = lead.lastError?.filled, lead.status != "replied" {
                Text(error).font(.caption).foregroundStyle(Color.danger).lineLimit(2)
            }
        }
        .contentShape(.rect)
        .onTapGesture {
            guard !editMode.isEditing, let contact = lead.contactId else { return }
            app.push(.contact(contact))
        }
        .accessibilityAddTraits(.isButton)
        .swipeActions(edge: .leading) {
            if canSchedule(lead, steps) {
                Button("Zakaži", systemImage: "calendar") { schedule(lead) }.tint(.accentColor)
            }
        }
        .swipeActions(edge: .trailing) {
            Button("Ukloni", systemImage: "trash", role: .destructive) { removing = [lead.id] }
            if lead.status == "active" {
                Button("Pauziraj", systemImage: "pause") { update([lead.id], "pause") }.tint(.orange)
            } else if lead.status == "paused" || lead.status == "error" {
                Button("Nastavi", systemImage: "play") { update([lead.id], "resume") }.tint(.green)
            }
        }
        .contextMenu {
            if let contact = lead.contactId {
                Button("Otvori kontakt", systemImage: "person") { app.push(.contact(contact)) }
                Button("Oslovljavanje", systemImage: "quote.opening") { sheet = .salutation(lead) }
            }
            if canSchedule(lead, steps) { Button("Termin slanja", systemImage: "calendar") { schedule(lead) } }
            Divider()
            Button("Pauziraj", systemImage: "pause") { update([lead.id], "pause") }
            Button("Nastavi", systemImage: "play") { update([lead.id], "resume") }
            Button("Kreni ispočetka", systemImage: "arrow.counterclockwise") { update([lead.id], "restart") }
            Button("Ukloni iz kampanje", systemImage: "trash", role: .destructive) { removing = [lead.id] }
        }
    }

    private func nextSend(_ lead: LeadsPage.Lead) -> String {
        if lead.hasTerm, lead.status == "active" || lead.status == "paused", let label = lead.termLabel { return label }
        guard lead.status == "active", let date = lead.nextSendAt else { return "—" }
        return date <= .now ? "u sledećem krugu" : Format.relative(date)
    }

    /// Niz nije završen, i lead nije odgovorio, odjavio se ili neisporučiv
    private func canSchedule(_ lead: LeadsPage.Lead, _ steps: Int) -> Bool {
        lead.nextStep <= steps && !["replied", "bounced", "unsubscribed"].contains(lead.status)
    }

    private func schedule(_ lead: LeadsPage.Lead) {
        sheet = .term(TermTarget(ids: [lead.id], name: lead.name?.filled ?? lead.email, lead: lead.hasTerm ? lead : nil, canClear: lead.hasTerm))
    }

    // MARK: Više odjednom

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        if editMode.isEditing {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Gotovo", systemImage: "checkmark", action: stopSelecting)
            }
            ToolbarItem(placement: .bottomBar) {
                AsyncButton(selection.isEmpty ? "Izaberi sve (\(screen.info?.leads.total ?? 0))" : "Izabrano \(selection.count)") {
                    if selection.isEmpty { await selectAll() } else { selection = [] }
                }
            }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            ToolbarItem(placement: .bottomBar) {
                Button("Zakaži slanje", systemImage: "calendar") {
                    let loaded = (screen.items ?? []).filter { selection.contains($0.id) }
                    // Za one koji nisu učitani se ne zna imaju li termin
                    sheet = .term(TermTarget(
                        ids: Array(selection), name: nil, lead: nil,
                        canClear: loaded.count < selection.count || loaded.contains(where: \.hasTerm)
                    ))
                }
                .disabled(selection.isEmpty)
            }
            ToolbarItem(placement: .bottomBar) {
                Menu("Radnje", systemImage: "ellipsis") {
                    Button("Pauziraj", systemImage: "pause") { update(Array(selection), "pause") }
                    Button("Nastavi", systemImage: "play") { update(Array(selection), "resume") }
                    Button("Kreni ispočetka", systemImage: "arrow.counterclockwise") { update(Array(selection), "restart") }
                    Button("Ukloni iz kampanje", systemImage: "trash", role: .destructive) { removing = Array(selection) }
                }
                .disabled(selection.isEmpty)
            }
        } else if !(screen.items?.isEmpty ?? true) {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Izaberi više", systemImage: "checkmark.circle") { withAnimation { editMode = .active } }
            }
        }
    }

    private func selectAll() async {
        struct IDs: Decodable { let ids: [Int] }
        do {
            let filter = object(["status": status?.rawValue, "search": term.trimmed])
            selection = Set(try await API.call(IDs.self, "getCampaignLeadIds", id, filter).ids)
        } catch {
            Toast.show(error.localizedDescription, .error)
        }
    }

    private func update(_ ids: [Int], _ action: String) {
        Task { if await app.run("updateCampaignLeads", id, ids, action), editMode.isEditing { stopSelecting() } }
    }
}

// MARK: Termin

struct TermTarget {
    let ids: [Int]
    let name: String?
    let lead: LeadsPage.Lead?
    let canClear: Bool
}

private struct TermSheet: View {
    let campaignId: Int
    let target: TermTarget
    let info: LeadsPage.Leads
    let done: () -> Void

    private let app = AppModel.shared

    @State private var isRange: Bool
    @State private var from: Date
    @State private var until: Date
    @State private var anyDay: Bool
    @Environment(\.dismiss) private var dismiss

    init(campaignId: Int, target: TermTarget, info: LeadsPage.Leads, done: @escaping () -> Void) {
        self.campaignId = campaignId
        self.target = target
        self.info = info
        self.done = done
        let today = Format.day(info.today) ?? .now
        let start = target.lead?.sendFrom.flatMap(Format.day) ?? today
        let end = target.lead?.sendUntil.flatMap(Format.day) ?? start
        // Raspon koji je već počeo se nastavlja od danas
        _from = State(initialValue: max(start, today))
        _until = State(initialValue: max(end, today))
        let isRange = target.lead != nil && target.lead?.sendFrom != target.lead?.sendUntil
        _isRange = State(initialValue: isRange)
        _anyDay = State(initialValue: isRange && target.lead?.sendAnyDay == true)
    }

    var body: some View {
        let today = Format.day(info.today) ?? .now
        FormSheet(title: "Termin slanja", confirm: "Zakaži", isDisabled: isRange && until < from) {
            let ok = await app.run("scheduleCampaignLeads", campaignId, target.ids, [
                "from": Format.isoDay(from), "until": Format.isoDay(isRange ? until : from), "anyDay": isRange && anyDay,
            ] as [String: Any])
            if ok, target.name == nil { done() }
            return ok
        } content: {
            Section {
                Picker("Vrsta", selection: $isRange.animation(.snappy)) {
                    Text("Datum").tag(false)
                    Text("Raspon datuma").tag(true)
                }
                .pickerStyle(.segmented)
                if isRange {
                    day("Od", $from, today)
                    day("Do", $until, from)
                    Toggle("Šalji i danima kada kampanja inače ne šalje", isOn: $anyDay)
                } else {
                    DayPicker("Datum", selection: $from, from: today)
                }
            } header: {
                Text(target.name ?? Format.count(target.ids.count, "izabran lead", "izabrana leada", "izabranih leadova")).textCase(nil)
            } footer: {
                Text("\(isRange && target.ids.count > 1 ? "Raspoređuje se ravnomerno kroz dane, između" : "Mejl ide između") \(Clock.text(info.windowStart)) i \(Clock.text(info.windowEnd)). Važi samo za sledeći mejl; ostali koraci idu po nizu. Ako u terminu ne ode (dnevni limit, pauza kampanje), ide po rasporedu.")
            }
            if target.canClear {
                Section {
                    AsyncButton("Ukloni termin", role: .destructive) {
                        if await app.run("clearCampaignLeadsTerm", campaignId, target.ids) {
                            if target.name == nil { done() }
                            dismiss()
                        }
                    }
                }
            }
        }
    }

    private func day(_ title: String, _ date: Binding<Date>, _ first: Date) -> some View {
        DatePicker(title, selection: date, in: first..., displayedComponents: .date)
            .environment(\.calendar, Format.calendar)
            .environment(\.timeZone, Format.calendar.timeZone)
    }
}

/// Minuti od ponoći ↔ „09:30”
enum Clock {
    static func text(_ minutes: Int) -> String { String(format: "%02d:%02d", minutes / 60, minutes % 60) }
}

private struct SalutationSheet: View {
    let lead: LeadsPage.Lead

    @State private var gender: String
    @State private var vocative: String

    init(lead: LeadsPage.Lead) {
        self.lead = lead
        _gender = State(initialValue: lead.gender ?? "")
        _vocative = State(initialValue: lead.vocative ?? "")
    }

    var body: some View {
        FormSheet(title: lead.name?.filled ?? lead.email, isDisabled: lead.contactId == nil) {
            await AppModel.shared.run("setContactSalutation", lead.contactId, ["gender": gender, "vocative": vocative])
        } content: {
            SalutationFields(firstName: lead.firstName ?? "", gender: $gender, vocative: $vocative)
        }
        .presentationDetents([.medium, .large])
    }
}

// MARK: Dodavanje iz kontakata

private struct AddContactsSheet: View {
    let campaignId: Int

    private let app = AppModel.shared

    @State private var category: String?
    @State private var status: String? = "none"
    @State private var term = ""
    @State private var skipsOthers = true
    @State private var count: Int?

    private var filter: [String: Any] {
        object(["category": category, "status": status, "search": term, "skipInOtherCampaigns": skipsOthers])
    }

    var body: some View {
        FormSheet(title: "Dodaj iz kontakata", confirm: "Dodaj", isDisabled: (count ?? 0) == 0) {
            await app.run("addContactsToCampaign", campaignId, filter)
        } content: {
            Section {
                Picker("Kategorija", selection: $category) {
                    Text("Sve kategorije").tag(String?.none)
                    Text("Bez kategorije").tag(Optional("none"))
                    ForEach(app.categories) { Text($0.label).tag(Optional($0.value)) }
                }
                Picker("Status u projektu", selection: $status) {
                    Text("Svi statusi").tag(String?.none)
                    Text(Status.none).tag(Optional("none"))
                    ForEach(Status.all.filter { $0 != Status.none }, id: \.self) { Text($0).tag(Optional($0)) }
                }
                TextField("Ime, firma ili mejl", text: $term).autocorrectionDisabled()
            }
            Section {
                Toggle("Preskoči kontakte koji su u drugoj kampanji", isOn: $skipsOthers)
            } footer: {
                Text("Da ista osoba ne dobija dva niza mejlova u isto vreme.")
            }
            Section {
                HStack {
                    Text("Odgovara filteru")
                    Spacer()
                    if let count {
                        Text(Format.count(count, "kontakt", "kontakta", "kontakata"))
                            .fontWeight(.semibold).monospacedDigit().contentTransition(.numericText())
                    } else {
                        ProgressView()
                    }
                }
            } footer: {
                Text("Dodaju se kontakti sa mejl adresom. Oni koji su već u kampanji ili na listi blokiranih se preskaču.")
            }
        }
        .task(id: [category ?? "", status ?? "", term, "\(skipsOthers)"]) {
            struct Count: Decodable { let count: Int }
            count = nil
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            do {
                let fresh = try await API.call(Count.self, "countContactsForCampaign", campaignId, filter).count
                if !Task.isCancelled { withAnimation { count = fresh } }
            } catch is CancellationError {
            } catch {
                Toast.show(error.localizedDescription, .error)
            }
        }
    }
}
