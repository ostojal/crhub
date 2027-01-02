import SwiftUI

struct InboxView: View {
    private enum Folder: String, CaseIterable, Identifiable {
        case all, unread, replies, auto, bounces

        var id: String { rawValue }
        var label: String {
            switch self {
            case .all: "Sve"
            case .unread: "Nepročitano"
            case .replies: "Odgovori"
            case .auto: "Automatski"
            case .bounces: "Neisporučeno"
            }
        }
    }

    private let app = AppModel.shared

    @State private var screen = PagedScreen<InboxPage>("inbox")
    @State private var folder = Folder.all
    @State private var label: InboxLabel?
    @State private var campaign: Int?
    @State private var labeling: InboxPage.Message?

    var body: some View {
        List {
            filters.barRow()
            if let messages = screen.items {
                ForEach(messages) { message in
                    row(message).plainRow()
                }
                MoreRow(screen: screen)
            }
        }
        .pageList()
        .overlay {
            if let items = screen.items {
                if items.isEmpty {
                    EmptyNote(
                        title: folder == .all && label == nil && campaign == nil ? "Inbox je prazan" : "Nema poruka",
                        symbol: "tray",
                        text: "Odgovori stižu iz sandučića na svakih 5 minuta."
                    )
                    .allowsHitTesting(false)
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .confirmationDialog(
            "Oznaka",
            isPresented: Binding { labeling != nil } set: { if !$0 { labeling = nil } },
            presenting: labeling
        ) { message in
            labels(message)
        }
        .navigationTitle("Inbox")
        .live(screen)
        .onChange(of: folder) { reload() }
        .onChange(of: label) { reload() }
        .onChange(of: campaign) { reload() }
    }

    private func reload() {
        Task {
            await screen.show([
                "f": folder == .all ? nil : folder.rawValue,
                "label": label?.rawValue,
                "c": campaign.map(String.init),
            ])
        }
    }

    private var filters: some View {
        PillRow {
            ForEach(Folder.allCases) { item in
                let unread = screen.info?.unread ?? 0
                FilterPill(title: item.label, count: item == .unread && unread > 0 ? unread : nil, isOn: folder == item) {
                    folder = item
                }
            }
            FilterMenu(title: label?.label ?? "Oznaka", isOn: label != nil) {
                Picker("Oznaka", selection: $label) {
                    Text("Sve oznake").tag(InboxLabel?.none)
                    ForEach(InboxLabel.allCases) { Text($0.label).tag(Optional($0)) }
                }
            }
            if let campaigns = screen.info?.campaigns, !campaigns.isEmpty {
                FilterMenu(title: campaigns.first { $0.id == campaign }?.name ?? "Kampanja", isOn: campaign != nil) {
                    Picker("Kampanja", selection: $campaign) {
                        Text("Sve kampanje").tag(Int?.none)
                        ForEach(campaigns) { Text($0.name).tag(Optional($0.id)) }
                    }
                }
            }
        }
    }

    private func row(_ message: InboxPage.Message) -> some View {
        NavigationLink(value: Route.message(message.id)) {
            HStack(alignment: .top, spacing: 12) {
                Initials(name: message.sender)
                    .overlay(alignment: .topLeading) {
                        if !message.isRead {
                            Circle().fill(Color.accentColor).frame(width: 12, height: 12)
                                .overlay { Circle().strokeBorder(Color.page, lineWidth: 2) }
                        }
                    }
                VStack(alignment: .leading, spacing: 3) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(message.sender)
                            .font(.subheadline.weight(message.isRead ? .medium : .bold))
                            .lineLimit(1)
                        Spacer(minLength: 8)
                        Text(Format.short(message.receivedAt))
                            .font(.caption)
                            .monospacedDigit()
                            .foregroundStyle(message.isRead ? Color.mutedText : .accentColor)
                    }
                    Text(message.subject?.filled ?? "(bez naslova)")
                        .font(.subheadline.weight(message.isRead ? .regular : .medium))
                        .lineLimit(1)
                    if let snippet = message.snippet?.filled {
                        Text(snippet).font(.footnote).foregroundStyle(Color.mutedText).lineLimit(2)
                    }
                    if message.kind != "reply" || message.label != nil {
                        HStack(spacing: 6) {
                            InboxKindBadge(kind: message.kind)
                            InboxLabelBadge(label: message.label)
                        }
                        .padding(.top, 3)
                    }
                }
            }
        }
        .navigationLinkIndicatorVisibility(.hidden)
        .accessibilityElement(children: .combine)
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            Button(
                message.isRead ? "Nepročitano" : "Pročitano",
                systemImage: message.isRead ? "envelope.badge" : "envelope.open"
            ) { mark(message, read: !message.isRead) }
                .tint(.accentColor)
        }
        .swipeActions(edge: .trailing) {
            Button("Oznaka", systemImage: "tag") { labeling = message }.tint(.indigo)
        }
        .contextMenu {
            Button(
                message.isRead ? "Označi kao nepročitano" : "Označi kao pročitano",
                systemImage: message.isRead ? "envelope.badge" : "envelope.open"
            ) { mark(message, read: !message.isRead) }
            Menu("Oznaka", systemImage: "tag") { labels(message) }
        }
    }

    @ViewBuilder
    private func labels(_ message: InboxPage.Message) -> some View {
        Button("Bez oznake") { set(message, label: nil) }
        ForEach(InboxLabel.allCases) { item in
            Button {
                set(message, label: item)
            } label: {
                if message.label == item.rawValue { Label(item.label, systemImage: "checkmark") } else { Text(item.label) }
            }
        }
    }

    private func change(_ message: InboxPage.Message, _ edit: (inout InboxPage.Message) -> Void) {
        guard let index = screen.items?.firstIndex(where: { $0.id == message.id }) else { return }
        withAnimation(.snappy) { edit(&screen.items![index]) }
    }

    private func mark(_ message: InboxPage.Message, read: Bool) {
        change(message) { $0.isRead = read }
        if read { Push.shared.clear(inboxId: message.id) }
        Task {
            if await app.run("markInboxRead", [message.id], read, success: "") { await app.refreshNotifications() }
            else { change(message) { $0.isRead = !read } }
        }
    }

    private func set(_ message: InboxPage.Message, label: InboxLabel?) {
        change(message) { $0.label = label?.rawValue }
        Task {
            if await !app.run("setInboxLabel", message.id, label?.rawValue) {
                change(message) { $0.label = message.label }
            }
        }
    }
}

/// Poslednji red spiska: kad se pojavi, učitava se nastavak
struct MoreRow<Response: PageResponse>: View {
    let screen: PagedScreen<Response>

    var body: some View {
        if screen.hasMore {
            ProgressView()
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
                .barRow()
                .id(screen.items?.count ?? 0)
                .task { await screen.loadMore() }
        }
    }
}
