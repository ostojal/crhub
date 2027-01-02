import SwiftUI

struct CampaignSettings: View {
    let id: Int

    @State private var screen: Screen<CampaignSettingsData>

    init(id: Int) {
        self.id = id
        _screen = State(initialValue: Screen("kampanja", ["id": "\(id)", "tab": "podesavanja"]))
    }

    var body: some View {
        Group {
            if let settings = screen.value?.settings {
                // Obrazac drži svoje vrednosti, pa osvežavanje ne briše započete izmene
                CampaignSettingsForm(settings: settings) { await screen.load() }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .task { await screen.load() }
    }
}

private struct CampaignSettingsForm: View {
    private struct Draft: Equatable {
        var name: String
        var timezone: String
        var sendDays: Set<Int>
        var from: Int
        var to: Int
        var dailyLimit: Int
        var newLimit: Int?
        var stopOnReply: Bool
        var stopOnAutoReply: Bool
        var trackOpens: Bool
        var trackClicks: Bool
        var unsubscribeLink: Bool
        var textOnly: Bool
        var accounts: Set<Int>
    }

    let settings: CampaignSettingsData.Settings
    let reload: () async -> Void
    private let app = AppModel.shared

    @State private var draft: Draft
    @State private var saved: Draft

    init(settings: CampaignSettingsData.Settings, reload: @escaping () async -> Void) {
        self.settings = settings
        self.reload = reload
        let campaign = settings.campaign
        let draft = Draft(
            name: campaign.name, timezone: campaign.timezone, sendDays: Set(campaign.sendDays),
            from: campaign.windowStart, to: campaign.windowEnd, dailyLimit: campaign.dailyLimit,
            newLimit: campaign.newLeadsDailyLimit, stopOnReply: campaign.stopOnReply,
            stopOnAutoReply: campaign.stopOnAutoReply, trackOpens: campaign.trackOpens,
            trackClicks: campaign.trackClicks, unsubscribeLink: campaign.unsubscribeLink,
            textOnly: campaign.textOnly, accounts: Set(settings.selectedAccountIds)
        )
        _draft = State(initialValue: draft)
        _saved = State(initialValue: draft)
    }

    var body: some View {
        PageForm {
            Section("Naziv kampanje") { TextField("Naziv", text: $draft.name) }

            Section {
                if settings.accounts.isEmpty {
                    Button("Poveži nalog") { app.push(.page(.accounts)) }
                }
                ForEach(settings.accounts) { account in
                    VStack(alignment: .leading, spacing: 6) {
                        CheckRow(title: account.email, detail: "\(account.dailyLimit)/dan", isOn: member(account.id, $draft.accounts))
                        if account.status != "active" || !account.canRead {
                            FlowLayout {
                                if account.status != "active" {
                                    Badge(
                                        text: account.status == "broken" ? "Veza prekinuta" : "Pauziran",
                                        look: account.status == "broken" ? .destructive : .secondary
                                    )
                                }
                                if !account.canRead { Badge(text: "Ne čita odgovore", look: .outline) }
                            }
                            .padding(.leading, 34)
                        }
                    }
                }
            } header: {
                Text("Nalozi za slanje (rotacija)")
            } footer: {
                let capacity = settings.accounts.filter { draft.accounts.contains($0.id) && $0.status == "active" }.reduce(0) { $0 + $1.dailyLimit }
                Text("Novi leadovi se ravnomerno raspoređuju na izabrane naloge; follow up uvek ide sa istog naloga kao prvi mejl. Dnevni kapacitet: \(capacity) mejlova.")
            }

            Section {
                HStack(spacing: 6) {
                    ForEach(Array(["P", "U", "S", "Č", "P", "S", "N"].enumerated()), id: \.offset) { index, letter in
                        let day = index + 1
                        let isOn = draft.sendDays.contains(day)
                        Button {
                            if isOn { draft.sendDays.remove(day) } else { draft.sendDays.insert(day) }
                        } label: {
                            Text(letter)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(isOn ? Color.white : .primary)
                                .frame(maxWidth: .infinity, minHeight: 38)
                                .background(isOn ? Color.primaryFill : Color.muted, in: .circle)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(["Ponedeljak", "Utorak", "Sreda", "Četvrtak", "Petak", "Subota", "Nedelja"][index])
                        .accessibilityAddTraits(isOn ? .isSelected : [])
                    }
                }
                DatePicker("Od", selection: time(\.from), displayedComponents: .hourAndMinute)
                DatePicker("Do", selection: time(\.to), displayedComponents: .hourAndMinute)
                Picker("Vremenska zona", selection: $draft.timezone) {
                    ForEach(settings.timezones.contains(draft.timezone) ? settings.timezones : [draft.timezone] + settings.timezones, id: \.self) {
                        Text($0).tag($0)
                    }
                }
            } header: {
                Text("Dani i vreme slanja")
            }

            Section {
                NumberField(title: "Mejlova dnevno (kampanja)", value: $draft.dailyLimit, range: 1...10_000)
                LabeledContent("Novih leadova dnevno") {
                    TextField("bez limita", value: $draft.newLimit, format: .number.grouping(.never))
                        .keyboardType(.numberPad)
                        .multilineTextAlignment(.trailing)
                }
            } header: {
                Text("Limiti")
            } footer: {
                Text("Pored limita kampanje važi i dnevni limit i razmak svakog naloga. Follow up-ovi imaju prednost nad novim leadovima.")
            }

            Section("Odgovori i praćenje") {
                toggle("Zaustavi niz kad lead odgovori", "Preporučeno. Odgovor se prepoznaje automatski, a kontakt dobija status „Dobijen odgovor”.", \.stopOnReply)
                toggle("Zaustavi niz i na automatski odgovor", "Inače „van kancelarije” ne prekida niz i follow up ide po rasporedu. Datum može da se pomeri iz poruke u Inbox-u.", \.stopOnAutoReply)
                toggle("Šalji kao čist tekst", "Bez formatiranja, slika i praćenja — i potpis gubi logo i boje. Najbolja isporučivost za lične mejlove.", \.textOnly)
                toggle("Link za odjavu", "Treba samo za masovne mejlove i newslettere. Odjavljeni idu na listu blokiranih.", \.unsubscribeLink)
                toggle("Prati otvaranja", "Nevidljiva slika u mejlu. Može da pogorša isporučivost, a Apple Mail broji otvaranja i kad ih nije bilo.", \.trackOpens, isOff: draft.textOnly)
                toggle("Prati klikove na linkove", "Linkovi idu preko aplikacije. Takođe može da utiče na isporučivost.", \.trackClicks, isOff: draft.textOnly)
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) {
            if draft != saved {
                HStack(spacing: 10) {
                    Button("Poništi") { withAnimation { draft = saved } }
                        .buttonStyle(.glass)
                    AsyncButton("Sačuvaj podešavanja", action: save)
                        .buttonStyle(.glassProminent)
                        .disabled(draft.name.trimmed.isEmpty || draft.sendDays.isEmpty)
                }
                .controlSize(.large)
                .padding(.bottom, 8)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.snappy, value: draft != saved)
    }

    private func toggle(_ title: String, _ text: String, _ path: WritableKeyPath<Draft, Bool>, isOff: Bool = false) -> some View {
        Toggle(isOn: Binding { draft[keyPath: path] && !isOff } set: { draft[keyPath: path] = $0 }) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                Text(text).font(.footnote).foregroundStyle(Color.mutedText)
            }
        }
        .disabled(isOff)
    }

    private func time(_ path: WritableKeyPath<Draft, Int>) -> Binding<Date> {
        let calendar = Calendar.current
        let midnight = calendar.startOfDay(for: .now)
        return Binding {
            // 24:00 ne postoji u biraču vremena
            let minutes = min(draft[keyPath: path], 1439)
            return calendar.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: midnight) ?? midnight
        } set: { date in
            let parts = calendar.dateComponents([.hour, .minute], from: date)
            draft[keyPath: path] = (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
        }
    }

    private func save() async {
        let sending = draft
        let ok = await app.run("updateCampaignSettings", settings.campaign.id, object([
            "name": sending.name, "timezone": sending.timezone, "sendDays": sending.sendDays.sorted(),
            "windowStart": sending.from, "windowEnd": sending.to, "dailyLimit": sending.dailyLimit,
            "newLeadsDailyLimit": sending.newLimit, "stopOnReply": sending.stopOnReply,
            "stopOnAutoReply": sending.stopOnAutoReply, "trackOpens": sending.trackOpens,
            "trackClicks": sending.trackClicks, "unsubscribeLink": sending.unsubscribeLink,
            "textOnly": sending.textOnly, "accountIds": sending.accounts.sorted(),
        ]))
        if ok {
            saved = sending
            await reload()
        }
    }
}

/// Ceo broj koji se kuca, sa granicama
struct NumberField: View {
    let title: String
    @Binding var value: Int
    let range: ClosedRange<Int>

    @FocusState private var isFocused: Bool

    var body: some View {
        LabeledContent(title) {
            TextField(title, value: $value, format: .number.grouping(.never))
                .keyboardType(.numberPad)
                .multilineTextAlignment(.trailing)
                .focused($isFocused)
                .onChange(of: isFocused) { if !isFocused { value = min(max(value, range.lowerBound), range.upperBound) } }
        }
    }
}
