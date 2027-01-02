import SwiftUI

/// Obaveštenja iz zvonca i stanje obaveštenja na ovom telefonu.
struct NotificationsView: View {
    private let app = AppModel.shared
    private let push = Push.shared

    @Environment(\.openURL) private var openURL

    var body: some View {
        NavigationStack {
            List {
                Group {
                    if let alerts = app.notifications?.alerts, !alerts.isEmpty {
                        Section {
                            ForEach(alerts, id: \.self) { alert in
                                Label {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(alert.title).font(.subheadline.weight(.semibold))
                                        Text(alert.body).font(.footnote).foregroundStyle(.secondary)
                                    }
                                } icon: {
                                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.red)
                                }
                            }
                        }
                    }

                    Section {
                        if let items = app.notifications?.items {
                            if items.isEmpty {
                                Text("Nema obaveštenja. Ovde stižu novi odgovori, neisporučeni mejlovi i prekinuti nalozi.")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                            }
                            ForEach(items) { item in
                                Button { select(item) } label: { row(item) }.buttonStyle(.plain)
                            }
                        } else {
                            ProgressView().frame(maxWidth: .infinity)
                        }
                    }

                    phone
                }
                .listRowBackground(Color.muted.opacity(0.7))
            }
            .scrollContentBackground(.hidden)
            .background(Color.page)
            .navigationTitle("Obaveštenja")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                CloseButton()
                if (app.notifications?.unread ?? 0) > 0 {
                    ToolbarItem(placement: .primaryAction) {
                        Button("Označi sve kao pročitano", systemImage: "checkmark") { markRead(nil) }
                    }
                }
            }
            .refreshable { await app.refreshNotifications() }
        }
        .task { await app.refreshNotifications() }
    }

    private func row(_ item: NotificationsState.Item) -> some View {
        HStack(alignment: .top, spacing: 12) {
            SymbolTile(symbol: symbol(item.kind), tint: item.kind == "reply" ? .primary : .orange, size: 34)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title).font(.subheadline.weight(item.read ? .regular : .semibold))
                if let body = item.body {
                    Text(body).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                }
                Text(Format.relative(item.createdAt)).font(.caption).foregroundStyle(.tertiary)
            }
            Spacer(minLength: 0)
            if !item.read {
                Circle().fill(Color.accentColor).frame(width: 8, height: 8).padding(.top, 6)
                    .accessibilityLabel("Novo")
            }
        }
        .contentShape(.rect)
    }

    @ViewBuilder
    private var phone: some View {
        Section("Na ovom telefonu") {
            switch push.status {
            case .active:
                Label("Uključena na ovom telefonu", systemImage: "checkmark.circle.fill")
                AsyncButton("Pošalji probno obaveštenje", systemImage: "paperplane") { await app.run("testPush") }
            case .denied:
                Label("Isključena u podešavanjima telefona", systemImage: "bell.slash")
                Button("Otvori podešavanja", systemImage: "gear") {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                }
            case .failed(let message):
                Label(message, systemImage: "exclamationmark.triangle")
                Button("Pokušaj ponovo", systemImage: "arrow.clockwise") { push.activate() }
            case .unknown:
                Label("Uključivanje…", systemImage: "hourglass")
            }
        }
    }

    private func select(_ item: NotificationsState.Item) {
        if !item.read { markRead(item.id) }
        app.open(item.href ?? "/inbox")
    }

    private func markRead(_ id: Int?) {
        guard var state = app.notifications else { return }
        // Vidi se odmah, a server se javi posle
        for index in state.items.indices where id == nil || state.items[index].id == id {
            state.items[index].read = true
        }
        state.unread = id == nil ? 0 : max(0, state.unread - 1)
        withAnimation { app.notifications = state }
        Task {
            _ = try? await API.call("markNotificationsRead", id.map { [[$0]] } ?? [])
            await app.refreshNotifications()
        }
    }

    private func symbol(_ kind: String) -> String {
        switch kind {
        case "reply": "arrowshape.turn.up.left.fill"
        case "bounce", "send_failed": "envelope.badge.shield.half.filled"
        case "account", "gmail": "bolt.slash.fill"
        case "task": "calendar.badge.checkmark"
        default: "bell.fill"
        }
    }
}
