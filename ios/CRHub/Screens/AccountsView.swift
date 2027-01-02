import SwiftUI

/// Nalozi sa kojih kampanje šalju, i lista blokiranih adresa
struct AccountsView: View {
    fileprivate enum Sheet: Identifiable {
        case smtp(AccountsData.Account?), settings(AccountsData.Account), block

        var id: String {
            switch self {
            case .smtp(let account): "smtp\(account?.id ?? 0)"
            case .settings(let account): "settings\(account.id)"
            case .block: "block"
            }
        }
    }

    private let app = AppModel.shared

    @State private var screen = Screen<AccountsData>("nalozi")
    @State private var sheet: Sheet?
    @State private var deleting: AccountsData.Account?

    var body: some View {
        Group {
            if let data = screen.value {
                CardScroll {
                    let capacity = data.accounts.filter { $0.status == "active" }.reduce(0) { $0 + $1.effectiveLimit }
                    Text("Ukupni dnevni kapacitet aktivnih naloga: \(capacity) mejlova").font(.subheadline).foregroundStyle(Color.mutedText)
                    if data.accounts.isEmpty {
                        Note(text: "Još nema naloga. Poveži Gmail / Google Workspace nalog ili dodaj bilo koji nalog preko SMTP-a (Outlook, Zoho, cPanel hosting…). Više naloga = više mejlova dnevno i bolja isporučivost.")
                    }
                    ForEach(data.accounts) { card($0) }
                    blocklist(data)
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationTitle("Email nalozi")
        .live(screen)
        .toolbar {
            if app.isAdmin {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Dodaj nalog", systemImage: "plus") {
                        Button("Poveži Gmail", systemImage: "envelope") { Task { await GmailConnect.campaigns() } }
                        Button("Dodaj SMTP/IMAP", systemImage: "server.rack") { sheet = .smtp(nil) }
                    }
                }
            }
        }
        .sheet(item: $sheet) { item in
            switch item {
            case .smtp(let account): SMTPForm(account: account, presets: screen.value?.presets ?? [])
            case .settings(let account): AccountSettings(account: account)
            case .block: BlockForm()
            }
        }
        .confirmationDialog(
            "Ukloniti nalog \(deleting?.email ?? "")?",
            isPresented: Binding { deleting != nil } set: { if !$0 { deleting = nil } }, titleVisibility: .visible, presenting: deleting
        ) { account in
            Button("Ukloni", role: .destructive) { Task { await app.run("deleteEmailAccount", account.id) } }
        } message: { _ in
            Text("Kampanje više neće slati sa njega. Poslati mejlovi i odgovori ostaju u istoriji.")
        }
    }

    private func card(_ account: AccountsData.Account) -> some View {
        Card {
            HStack(alignment: .top, spacing: 10) {
                SymbolTile(symbol: account.provider == "gmail" ? "envelope" : "server.rack", tint: account.status == "broken" ? .red : .sky, size: 36)
                VStack(alignment: .leading, spacing: 5) {
                    Text(account.email).font(.subheadline.weight(.semibold)).lineLimit(1).truncationMode(.middle)
                    HStack(spacing: 6) {
                        switch account.status {
                        case "active": Badge(text: "Aktivan", look: .outline)
                        case "broken": Badge(text: "Veza prekinuta", look: .destructive)
                        default: Badge(text: "Pauziran", look: .secondary)
                        }
                        Badge(text: account.provider == "gmail" ? "Gmail" : "SMTP", look: .secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Menu {
                    Button("Proveri vezu", systemImage: "powerplug") { Task { await app.run("testEmailAccount", account.id) } }
                    if app.isAdmin {
                        Button("Podešavanja", systemImage: "slider.horizontal.3") { sheet = .settings(account) }
                        if account.provider == "smtp" {
                            Button("SMTP/IMAP", systemImage: "server.rack") { sheet = .smtp(account) }
                        } else {
                            Button("Poveži ponovo", systemImage: "arrow.clockwise") { Task { await GmailConnect.campaigns() } }
                        }
                        Button("Ukloni nalog", systemImage: "trash", role: .destructive) { deleting = account }
                    }
                } label: {
                    Image(systemName: "ellipsis").frame(width: 40, height: 36).contentShape(.rect)
                }
                .accessibilityLabel("Radnje za \(account.email)")
            }
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text("Danas \(account.sentToday) / \(account.effectiveLimit)").monospacedDigit()
                    Spacer()
                    if account.rampUp, account.effectiveLimit < account.dailyLimit { Text("zagrevanje, cilj \(account.dailyLimit)") }
                }
                ProgressBar(value: account.effectiveLimit > 0 ? min(1, Double(account.sentToday) / Double(account.effectiveLimit)) : 0)
                Text(detail(account))
            }
            .font(.footnote)
            .foregroundStyle(Color.mutedText)
            if let until = account.pausedUntil {
                Note(text: "Slanje je na pauzi do \(Format.dateTime(until)). Nastavlja se samo, a leadovi čekaju.", tint: .amber, symbol: "pause.circle")
            }
            if let error = account.lastError?.filled ?? account.lastSyncError?.filled {
                Note(text: error, tint: .red, symbol: "exclamationmark.triangle")
            }
        }
    }

    private func detail(_ account: AccountsData.Account) -> String {
        let gap = account.minIntervalMinutes == account.maxIntervalMinutes
            ? "\(account.minIntervalMinutes)" : "\(account.minIntervalMinutes)–\(account.maxIntervalMinutes)"
        let reading = account.canRead
            ? account.lastSyncOkAt.map { "odgovori provereni \(Format.relative($0))" } ?? "čita odgovore"
            : "ne čita odgovore"
        return [account.fromName?.filled, "razmak \(gap) min", reading].compactMap { $0 }.joined(separator: " · ")
    }

    private func blocklist(_ data: AccountsData) -> some View {
        Card(title: "Lista blokiranih (\(data.blockedTotal))", symbol: "hand.raised") {
            Text("Adrese i domeni kojima nijedna kampanja ne šalje, a pre ručnog slanja aplikacija traži potvrdu. Ovde automatski završavaju odjavljeni i neisporučive adrese. Domen (npr. konkurent.rs) blokira sve adrese na njemu.")
                .font(.footnote).foregroundStyle(Color.mutedText)
            Button("Dodaj na listu", systemImage: "plus") { sheet = .block }.buttonStyle(.action(.outline))
            Rows(data: data.blocklist) { entry in
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(entry.value).font(.subheadline).lineLimit(1).truncationMode(.middle)
                        Text(Format.date(entry.createdAt)).font(.caption).foregroundStyle(Color.mutedText)
                    }
                    Spacer(minLength: 4)
                    Badge(text: ["manual": "Ručno", "unsubscribe": "Odjava", "bounce": "Neisporučivo"][entry.reason] ?? entry.reason, look: .secondary)
                    AsyncButton("Ukloni \(entry.value)", systemImage: "xmark") { await app.run("removeBlocklistEntry", entry.id) }
                        .labelStyle(.iconOnly).foregroundStyle(Color.mutedText).frame(width: 36, height: 36)
                }
            }
        }
    }
}

private struct BlockForm: View {
    @State private var text = ""

    var body: some View {
        FormSheet(title: "Dodaj na listu blokiranih", confirm: "Dodaj", isDisabled: text.trimmed.isEmpty) {
            await AppModel.shared.run("addBlocklistEntries", text)
        } content: {
            Section {
                TextField(String("ime@firma.rs, drugi@firma.rs, konkurent.rs"), text: $text, axis: .vertical)
                    .lineLimit(4...12).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
            } footer: {
                Text("Adrese i domeni, odvojeni zarezom, razmakom ili novim redom.")
            }
        }
        .presentationDetents([.medium, .large])
    }
}

/// Razmak između dva mejla sa naloga: svaki put nasumično u opsegu od–do
private struct IntervalFields: View {
    @Binding var from: Int
    @Binding var to: Int

    var body: some View {
        Section {
            NumberField(title: "Od (minuta)", value: $from, range: 1...240)
            NumberField(title: "Do (minuta)", value: $to, range: 1...240)
        } header: {
            Text("Razmak između mejlova (nasumično)")
        } footer: {
            if to >= from, from > 0 {
                Text("Posle svakog mejla nalog čeka nasumično između \(from) i \(to) min — najviše oko \(120 / (from + to)) mejlova na sat.")
            } else {
                Text("„Do” mora biti veće ili jednako „od”.").foregroundStyle(Color.danger)
            }
        }
    }
}

private struct SMTPForm: View {
    let account: AccountsData.Account?
    let presets: [AccountsData.Preset]

    @State private var preset: String
    @State private var email: String
    @State private var fromName: String
    @State private var smtpHost: String
    @State private var smtpPort: Int
    @State private var smtpSecure: Bool
    @State private var smtpUser: String
    @State private var smtpPassword = ""
    @State private var imapHost: String
    @State private var imapPort: Int
    @State private var imapSecure: Bool
    @State private var imapUser: String
    @State private var imapPassword = ""
    @State private var imapSame = true
    @State private var dailyLimit: Int
    @State private var from: Int
    @State private var to: Int

    init(account: AccountsData.Account?, presets: [AccountsData.Preset]) {
        self.account = account
        self.presets = presets
        let smtp = account?.smtp
        let first = presets.first { $0.id == "gmail" } ?? presets.first
        _preset = State(initialValue: first?.id ?? "")
        _email = State(initialValue: account?.email ?? "")
        _fromName = State(initialValue: account?.fromName ?? "")
        _smtpHost = State(initialValue: smtp?.host ?? first?.smtpHost ?? "")
        _smtpPort = State(initialValue: smtp?.port ?? first?.smtpPort ?? 465)
        _smtpSecure = State(initialValue: smtp?.secure ?? first?.smtpSecure ?? true)
        _smtpUser = State(initialValue: smtp?.user ?? "")
        _imapHost = State(initialValue: smtp?.imapHost ?? first?.imapHost ?? "")
        _imapPort = State(initialValue: smtp?.imapPort ?? first?.imapPort ?? 993)
        _imapSecure = State(initialValue: smtp?.imapSecure ?? first?.imapSecure ?? true)
        _imapUser = State(initialValue: smtp?.imapUser ?? "")
        _dailyLimit = State(initialValue: account?.dailyLimit ?? 30)
        _from = State(initialValue: account?.minIntervalMinutes ?? 5)
        _to = State(initialValue: account?.maxIntervalMinutes ?? 10)
    }

    var body: some View {
        FormSheet(
            title: account == nil ? "Novi SMTP nalog" : "SMTP/IMAP",
            isDisabled: email.trimmed.isEmpty || smtpHost.trimmed.isEmpty || (account == nil && smtpPassword.isEmpty) || to < from,
            action: save
        ) {
            if account == nil {
                Section {
                    Picker("Provajder", selection: $preset) { ForEach(presets) { Text($0.label).tag($0.id) } }
                        .onChange(of: preset) { apply() }
                } footer: {
                    if let hint = presets.first(where: { $0.id == preset })?.hint?.filled { Text(hint) }
                }
            }
            Section {
                plain("Email adresa", $email).keyboardType(.emailAddress)
                TextField("Ime pošiljaoca", text: $fromName)
            } footer: {
                Text("SMTP služi za slanje, IMAP za čitanje odgovora. Veza se proverava pre čuvanja. Lozinke se čuvaju šifrovane.")
            }
            Section("SMTP (slanje)") {
                plain("Server, npr. mail.firma.rs", $smtpHost)
                NumberField(title: "Port", value: $smtpPort, range: 1...65535)
                    .onChange(of: smtpPort) { smtpSecure = smtpPort == 465 }
                Toggle("SSL/TLS od početka (port 465)", isOn: $smtpSecure)
                plain("Korisničko ime (prazno = email)", $smtpUser)
                SecureField(account == nil ? "Lozinka" : "Lozinka (prazno = ostaje ista)", text: $smtpPassword)
            }
            Section("IMAP (čitanje odgovora)") {
                plain("Server (prazno = bez čitanja odgovora)", $imapHost)
                NumberField(title: "Port", value: $imapPort, range: 1...65535)
                    .onChange(of: imapPort) { imapSecure = imapPort == 993 }
                Toggle("SSL/TLS (port 993)", isOn: $imapSecure)
                Toggle("Isto korisničko ime i lozinka kao za SMTP", isOn: $imapSame.animation())
                if !imapSame {
                    plain("Korisničko ime", $imapUser)
                    SecureField(account == nil ? "Lozinka" : "Lozinka (prazno = ostaje ista)", text: $imapPassword)
                }
            }
            Section { NumberField(title: "Dnevni limit (mejlova)", value: $dailyLimit, range: 1...2000) }
            IntervalFields(from: $from, to: $to)
        }
    }

    private func plain(_ title: String, _ text: Binding<String>) -> some View {
        TextField(title, text: text).textInputAutocapitalization(.never).autocorrectionDisabled()
    }

    private func apply() {
        guard let item = presets.first(where: { $0.id == preset }) else { return }
        smtpHost = item.smtpHost
        smtpPort = item.smtpPort
        imapHost = item.imapHost
        imapPort = item.imapPort
        // Promena porta pogađa šifrovanje, a provajder ga zna; zato posle nje
        Task {
            smtpSecure = item.smtpSecure
            imapSecure = item.imapSecure
        }
    }

    private func save() async -> Bool {
        var input: [String: Any] = [
            "email": email.trimmed, "fromName": fromName, "smtpHost": smtpHost.trimmed, "smtpPort": smtpPort,
            "smtpSecure": smtpSecure, "smtpUser": smtpUser.trimmed, "smtpPassword": smtpPassword,
            "imapHost": imapHost.trimmed, "imapPort": imapPort, "imapSecure": imapSecure, "imapUser": imapUser.trimmed,
            "imapPassword": imapPassword, "imapSameAsSmtp": imapSame, "dailyLimit": dailyLimit,
            "minIntervalMinutes": from, "maxIntervalMinutes": to,
        ]
        if let account { input["id"] = account.id }
        return await AppModel.shared.run("saveSmtpAccount", input)
    }
}

private struct AccountSettings: View {
    let account: AccountsData.Account

    @State private var fromName: String
    @State private var dailyLimit: Int
    @State private var from: Int
    @State private var to: Int
    @State private var rampUp: Bool
    @State private var rampStart: Int
    @State private var rampStep: Int
    @State private var paused: Bool
    @State private var signature: HTMLEditorModel

    init(account: AccountsData.Account) {
        self.account = account
        _fromName = State(initialValue: account.fromName ?? "")
        _dailyLimit = State(initialValue: account.dailyLimit)
        _from = State(initialValue: account.minIntervalMinutes)
        _to = State(initialValue: account.maxIntervalMinutes)
        _rampUp = State(initialValue: account.rampUp)
        _rampStart = State(initialValue: account.rampStart)
        _rampStep = State(initialValue: account.rampStep)
        _paused = State(initialValue: account.status == "paused")
        _signature = State(initialValue: HTMLEditorModel(HTMLText.html(account.signature ?? "")))
    }

    var body: some View {
        FormSheet(title: account.email, isDisabled: to < from) {
            await AppModel.shared.run("updateAccountSettings", [
                "id": account.id, "fromName": fromName, "dailyLimit": dailyLimit, "minIntervalMinutes": from,
                "maxIntervalMinutes": to, "rampUp": rampUp, "rampStart": rampStart, "rampStep": rampStep,
                "signature": signature.html, "paused": paused,
            ] as [String: Any])
        } content: {
            Section("Ime pošiljaoca") { TextField("Ime Prezime", text: $fromName) }
            Section { NumberField(title: "Dnevni limit (mejlova)", value: $dailyLimit, range: 1...2000) }
            IntervalFields(from: $from, to: $to)
            Section {
                Toggle("Postepeno zagrevanje", isOn: $rampUp.animation())
                if rampUp {
                    NumberField(title: "Kreće od (mejlova dnevno)", value: $rampStart, range: 1...2000)
                    NumberField(title: "Povećanje svakog dana za", value: $rampStep, range: 1...2000)
                }
            } footer: {
                Text("Kreće od manjeg broja mejlova dnevno i svakog dana raste, do dnevnog limita. Preporučeno za nove naloge i domene.")
            }
            Section {
                Toggle("Pauziraj slanje sa ovog naloga", isOn: $paused).disabled(account.status == "broken")
            } footer: {
                Text("Odgovori se i dalje čitaju.")
            }
            Section {
                NavigationLink {
                    HTMLEditor(model: signature, placeholder: "Ime Prezime, pozicija, telefon…", placeholders: [])
                        .background(Color.page)
                        .navigationTitle("Potpis")
                        .navigationBarTitleDisplayMode(.inline)
                } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Potpis")
                        Text(HTMLText.plain(signature.html).filled ?? "Bez potpisa").font(.footnote).foregroundStyle(Color.mutedText).lineLimit(2)
                    }
                }
            } footer: {
                Text("Kampanje ga dodaju na kraj svakog mejla sa ovog naloga.")
            }
        }
    }
}
