import SwiftUI

/// Sve ostale strane, i pretraga kontakata i kampanja.
struct MenuView: View {
    private struct Found: Decodable {
        struct Contact: Decodable, Identifiable { let id: Int; let name: String; let detail: String? }
        let contacts: [Contact]
        let campaigns: [Named]
    }

    private let app = AppModel.shared

    @State private var term = ""
    @State private var found: Found?
    @State private var isSearching = false
    @State private var isShowingAccount = false

    var body: some View {
        List {
            if term.trimmed.isEmpty { menu } else { results }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Color.page)
        .navigationTitle("Meni")
        .searchable(text: $term, prompt: "Ime, firma, mejl ili kampanja")
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .task(id: term) { await search() }
        .overlay {
            if term.trimmed.count >= 2, !isSearching, isEmpty { ContentUnavailableView.search(text: term) }
        }
        .sheet(isPresented: $isShowingAccount) { AccountView() }
    }

    @ViewBuilder
    private var menu: some View {
        if let me = app.me {
            Section {
                Button { isShowingAccount = true } label: {
                    HStack(spacing: 12) {
                        Initials(name: me.name, size: 48)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(me.name).font(.headline)
                            Text(me.email).font(.footnote).foregroundStyle(Color.mutedText)
                        }
                        Spacer()
                        RoleBadge(role: me.role)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
            .listRowBackground(Color.card.background(Color.muted.opacity(0.5)))
        }
        pages("Strane", Page.main(for: app.role).filter { !app.bar.contains($0) })
        pages("Podešavanja", Page.settings(for: app.role).filter { !app.bar.contains($0) })
        Section {
            NavigationLink(value: Route.tabBar) {
                HStack(spacing: 12) {
                    SymbolTile(symbol: "dock.rectangle", tint: .slate, size: 32)
                    Text("Donja traka")
                }
            }
        } footer: {
            Text("Izaberi koje su ti strane uvek pod palcem.")
        }
        .listRowBackground(Color.card.background(Color.muted.opacity(0.5)))
    }

    @ViewBuilder
    private func pages(_ title: String, _ pages: [Page]) -> some View {
        if !pages.isEmpty {
            Section(title) {
                ForEach(pages) { page in
                    NavigationLink(value: Route.page(page)) { PageRow(page: page, showsUnread: true) }
                }
            }
            .listRowBackground(Color.card.background(Color.muted.opacity(0.5)))
        }
    }

    private var matches: [Page] {
        Page.all(for: app.role).filter { $0.title.localizedStandardContains(term.trimmed) }
    }

    private var isEmpty: Bool {
        matches.isEmpty && (found.map { $0.contacts.isEmpty && $0.campaigns.isEmpty } ?? true)
    }

    @ViewBuilder
    private var results: some View {
        if let contacts = found?.contacts, !contacts.isEmpty {
            Section("Kontakti") {
                ForEach(contacts) { contact in
                    NavigationLink(value: Route.contact(contact.id)) {
                        HStack(spacing: 12) {
                            Initials(name: contact.name, size: 36)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(contact.name).font(.subheadline.weight(.medium))
                                if let detail = contact.detail?.filled {
                                    Text(detail).font(.footnote).foregroundStyle(Color.mutedText).lineLimit(1)
                                }
                            }
                        }
                    }
                }
            }
        }
        if let campaigns = found?.campaigns, !campaigns.isEmpty {
            Section("Kampanje") {
                ForEach(campaigns) { campaign in
                    NavigationLink(value: Route.campaign(campaign.id)) {
                        HStack(spacing: 12) {
                            SymbolTile(symbol: "megaphone", tint: .orange, size: 36)
                            Text(campaign.name).font(.subheadline.weight(.medium))
                        }
                    }
                }
            }
        }
        if !matches.isEmpty {
            Section("Strane") {
                ForEach(matches) { page in
                    NavigationLink(value: Route.page(page)) { PageRow(page: page) }
                }
            }
        }
    }

    private func search() async {
        let term = term.trimmed
        guard term.count >= 2 else {
            found = nil
            isSearching = false
            return
        }
        isSearching = true
        // Kratka zadrška dok se kuca
        try? await Task.sleep(for: .milliseconds(200))
        guard !Task.isCancelled else { return }
        let result = try? await API.call(Found.self, "quickSearch", term)
        guard !Task.isCancelled else { return }
        found = result
        isSearching = false
    }
}

struct PageRow: View {
    let page: Page
    var showsUnread = false

    var body: some View {
        HStack(spacing: 12) {
            SymbolTile(symbol: page.symbol, tint: page.tint, size: 32)
            Text(page.title)
            if page == .inbox, showsUnread, AppModel.shared.inboxUnread > 0 {
                Spacer()
                Text("\(AppModel.shared.inboxUnread)").monospacedDigit().foregroundStyle(Color.mutedText)
            }
        }
    }
}

/// Nalog: ko je prijavljen, tema, obaveštenja i odjava.
struct AccountView: View {
    @Bindable private var app = AppModel.shared

    @Environment(\.dismiss) private var dismiss
    @State private var isSigningOut = false

    var body: some View {
        NavigationStack {
            PageForm {
                if let me = app.me {
                    Section {
                        LabeledContent("Ime", value: me.name)
                        LabeledContent("Email", value: me.email)
                        LabeledContent("Uloga") { RoleBadge(role: me.role) }
                    }
                }
                Section("Izgled") {
                    Picker("Tema", selection: $app.theme) {
                        ForEach(AppModel.Theme.allCases) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.segmented)
                }
                Section {
                    NavigationLink("Politika privatnosti") { PrivacyView() }
                }
                Section {
                    Button("Odjavi se", role: .destructive) { isSigningOut = true }
                }
            }
            .navigationTitle("Nalog")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { CloseButton() }
            .confirmationDialog("Odjavi se iz aplikacije?", isPresented: $isSigningOut, titleVisibility: .visible) {
                Button("Odjavi se", role: .destructive) {
                    dismiss()
                    Task { await app.signOut() }
                }
            } message: {
                Text("Obaveštenja na ovaj telefon više neće stizati.")
            }
        }
    }
}
