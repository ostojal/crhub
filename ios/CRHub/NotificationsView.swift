import SwiftUI

/// Obaveštenja iz zvonca i stanje obaveštenja na ovom telefonu.
struct NotificationsView: View {
    let page: WebViewController
    let open: (NotificationsState.Item) -> Void

    @ObservedObject private var shell = Shell.shared
    @ObservedObject private var push = Push.shared
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    @State private var isTesting = false
    @State private var testResult: String?

    var body: some View {
        NavigationStack {
            List {
                if let alerts = shell.notifications?.alerts, !alerts.isEmpty {
                    Section {
                        ForEach(alerts, id: \.body) { alert in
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
                    if let items = shell.notifications?.items {
                        if items.isEmpty {
                            Text("Nema obaveštenja. Ovde stižu novi odgovori, neisporučeni mejlovi i prekinuti nalozi.")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        ForEach(items) { item in
                            Button { select(item) } label: { row(item) }
                                .buttonStyle(.plain)
                        }
                    } else {
                        ProgressView().frame(maxWidth: .infinity)
                    }
                }

                phone
            }
            .navigationTitle("Obaveštenja")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Zatvori", systemImage: "xmark") { dismiss() }
                }
                if (shell.notifications?.unread ?? 0) > 0 {
                    ToolbarItem(placement: .primaryAction) {
                        Button("Označi sve kao pročitano", systemImage: "checkmark") { markRead(nil) }
                    }
                }
            }
        }
        .task { _ = try? await page.call("reloadNotifications") }
    }

    private func row(_ item: NotificationsState.Item) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: symbol(item.kind))
                .foregroundStyle(item.kind == "reply" ? Color.accentColor : .orange)
                .frame(width: 24)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.title)
                    .font(.subheadline.weight(item.read ? .regular : .semibold))
                if let body = item.body {
                    Text(body).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                }
                Text(time(item.createdAt)).font(.caption).foregroundStyle(.tertiary)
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
        Section {
            switch push.status {
            case .active:
                Label("Uključena na ovom telefonu", systemImage: "checkmark.circle.fill")
                Button(isTesting ? "Šaljem…" : "Pošalji probno obaveštenje", systemImage: "paperplane") { test() }
                    .disabled(isTesting)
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
        } header: {
            Text("Na ovom telefonu")
        } footer: {
            if let testResult { Text(testResult) }
        }
    }

    private func select(_ item: NotificationsState.Item) {
        if !item.read { markRead(item.id) }
        open(item)
    }

    private func markRead(_ id: Int?) {
        let argument: Any = id ?? NSNull()
        Task { _ = try? await page.call("markRead", [argument]) }
    }

    private func test() {
        isTesting = true
        Task {
            switch await page.action("testPush") {
            case .success(let message): testResult = message
            case .failure(let error): testResult = error.localizedDescription
            }
            isTesting = false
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

    private func time(_ iso: String) -> String {
        let style = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        guard let date = (try? style.parse(iso)) ?? (try? Date(iso, strategy: .iso8601)) else { return "" }
        return date.formatted(.relative(presentation: .named))
    }
}
