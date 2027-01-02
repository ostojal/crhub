import SwiftUI

struct MessageView: View {
    let id: Int

    private let app = AppModel.shared

    @State private var screen: Screen<MessageDetail>
    @State private var isReplying = false
    @State private var isScheduling = false
    @Environment(\.openURL) private var openURL

    init(id: Int) {
        self.id = id
        _screen = State(initialValue: Screen("poruka", ["id": "\(id)"]))
    }

    var body: some View {
        Group {
            if let detail = screen.value {
                content(detail)
            } else {
                LoadState(error: screen.error) { await screen.load() }.background(Color.page)
            }
        }
        .navigationTitle(screen.value?.message.sender ?? "Poruka")
        // Odmah, da se traka ne menja kad poruka stigne
        .toolbar(.hidden, for: .tabBar)
        .live(screen)
        .task(id: screen.value?.message.isRead) { await markRead() }
    }

    private func content(_ detail: MessageDetail) -> some View {
        let message = detail.message
        let canReply = detail.canReply && message.kind != "bounce"
        return CardScroll {
            header(message)
            if let note = detail.replyNote, message.kind != "bounce" { Note(text: note, tint: .amber) }
            if let followUp = detail.followUp, message.kind != "bounce" {
                FollowUpCard(followUp: followUp, isImportant: message.kind == "auto_reply") { isScheduling = true }
                    .sheet(isPresented: $isScheduling) { FollowUpSheet(messageId: id, followUp: followUp) }
            }
            ForEach(detail.thread) { item in ThreadCard(item: item, name: message.sender) }
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Još", systemImage: "ellipsis") {
                    Button("Označi kao nepročitano", systemImage: "envelope.badge") { markUnread() }
                    if let url = message.gmailUrl.flatMap(URL.init) {
                        Button("Otvori u Gmail-u", systemImage: "arrow.up.right.square") { openURL(url) }
                    }
                }
            }
            ToolbarItem(placement: .bottomBar) { labelMenu(message) }
            ToolbarSpacer(.flexible, placement: .bottomBar)
            if canReply {
                ToolbarItem(placement: .bottomBar) {
                    Button("Odgovori", systemImage: "arrowshape.turn.up.left.fill") { isReplying = true }
                        .labelStyle(.titleAndIcon)
                        .buttonStyle(.glassProminent)
                        .tint(Color.primaryFill)
                        .foregroundStyle(.white)
                }
            }
        }
        .sheet(isPresented: $isReplying) { ReplyView(message: message) }
    }

    private func header(_ message: MessageDetail.Message) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(message.subject?.filled ?? "(bez naslova)")
                .font(.title3.weight(.semibold))
                .textSelection(.enabled)
            HStack(spacing: 12) {
                Initials(name: message.sender)
                VStack(alignment: .leading, spacing: 2) {
                    Text(message.fromName?.filled ?? message.fromEmail).font(.subheadline.weight(.medium))
                    Text(message.fromEmail).font(.footnote).foregroundStyle(Color.mutedText).textSelection(.enabled)
                }
                Spacer(minLength: 0)
                Text(Format.dateTime(message.receivedAt))
                    .font(.caption).monospacedDigit().foregroundStyle(Color.mutedText)
            }
            FlowLayout {
                InboxKindBadge(kind: message.kind)
                InboxLabelBadge(label: message.label)
                BlockedBadge(reason: message.blocked?.reason)
            }
            if message.contactId != nil || message.campaignId != nil { Divider() }
            if let contact = message.contactId {
                HStack {
                    Button {
                        app.push(.contact(contact))
                    } label: {
                        Label(
                            [message.contactName, message.company].compactMap { $0?.filled }.joined(separator: " · ").filled
                                ?? "Otvori kontakt",
                            systemImage: "person.crop.circle"
                        )
                        .lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    StatusMenu(status: message.contactStatus) { status in
                        screen.value?.message.contactStatus = status
                        if await !app.run("setInboxContactStatus", id, status) {
                            screen.value?.message.contactStatus = message.contactStatus
                        }
                    }
                }
                .font(.subheadline)
            }
            if let campaign = message.campaignId {
                let label = Label(message.campaignName ?? "Kampanja #\(campaign)", systemImage: "megaphone").font(.subheadline)
                if app.isManager {
                    Button { app.push(.campaign(campaign)) } label: { label }
                } else {
                    label
                }
            }
            if let account = message.toEmail?.filled {
                Text("Stiglo na \(account)").font(.caption).foregroundStyle(Color.mutedText)
            }
        }
        .padding(.bottom, 4)
    }

    private func labelMenu(_ message: MessageDetail.Message) -> some View {
        Menu {
            Picker("Oznaka", selection: Binding {
                message.label.flatMap(InboxLabel.init)
            } set: { label in
                Task { await set(label, previous: message.label) }
            }) {
                Text("Bez oznake").tag(InboxLabel?.none)
                ForEach(InboxLabel.allCases) { Text($0.label).tag(Optional($0)) }
            }
        } label: {
            Label(message.label.flatMap(InboxLabel.init)?.label ?? "Oznaka", systemImage: "tag")
                .labelStyle(.titleAndIcon)
        }
    }

    private func set(_ label: InboxLabel?, previous: String?) async {
        screen.value?.message.label = label?.rawValue
        // Ove dve oznake na serveru menjaju i kontakt
        let message: String? =
            switch label {
            case .interested: "Sačuvano — kontakt je označen kao zainteresovan."
            case .notInterested: "Sačuvano — kontakt je dobio status „Odbijeno”."
            default: nil
            }
        if await !app.run("setInboxLabel", id, label?.rawValue, success: message) {
            screen.value?.message.label = previous
        }
    }

    /// Otvorena poruka je pročitana
    private func markRead() async {
        guard screen.value?.message.isRead == false else { return }
        guard (try? await API.call("markInboxRead", [[id], true])) != nil else { return }
        screen.value?.message.isRead = true
        Push.shared.clear(inboxId: id)
        app.finished(nil)
        await app.refreshNotifications()
    }

    private func markUnread() {
        Task {
            guard await app.run("markInboxRead", [id], false) else { return }
            app.paths[app.tab]?.removeLast()
            await app.refreshNotifications()
        }
    }
}

private struct ThreadCard: View {
    let item: MessageDetail.ThreadItem
    let name: String

    @State private var isExpanded: Bool
    @State private var showsHTML = false

    init(item: MessageDetail.ThreadItem, name: String) {
        self.item = item
        self.name = name
        _isExpanded = State(initialValue: item.current)
    }

    var body: some View {
        let text = item.text.trimmed
        VStack(alignment: .leading, spacing: 10) {
            Button {
                withAnimation(.snappy(duration: 0.25)) { isExpanded.toggle() }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: item.isOutgoing ? "arrow.up.right" : "arrow.down.left")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(item.isOutgoing ? Color.mutedText : .accentColor)
                    Text(item.isOutgoing ? "Ti" + (item.step.map { " · korak \($0)" } ?? "") : name)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                    Spacer(minLength: 8)
                    if let date = item.date {
                        Text(Format.dateTime(date)).font(.caption).monospacedDigit().foregroundStyle(Color.mutedText)
                    }
                    Image(systemName: "chevron.down")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(Color.mutedText)
                        .rotationEffect(.degrees(isExpanded ? 180 : 0))
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)

            if isExpanded {
                if showsHTML, let html = item.html {
                    HTMLView(html: html)
                } else {
                    Text(text.isEmpty ? "(prazna poruka)" : text).font(.callout).textSelection(.enabled)
                }
                if item.html != nil, !item.isOutgoing {
                    Button(showsHTML ? "Prikaži kao tekst" : "Prikaži originalni izgled") { showsHTML.toggle() }
                        .font(.footnote)
                }
            } else {
                Text(text.split(whereSeparator: \.isWhitespace).joined(separator: " "))
                    .font(.footnote).foregroundStyle(Color.mutedText).lineLimit(1)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(item.isOutgoing ? Color.muted.opacity(0.6) : .card, in: .rect(cornerRadius: 18, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(item.current ? Color.accentColor.opacity(0.5) : .line, lineWidth: item.current ? 1.5 : 1)
        }
        .padding(item.isOutgoing ? .leading : .trailing, 20)
    }
}

// MARK: Odgovor

struct ReplyView: View {
    let message: MessageDetail.Message

    private let app = AppModel.shared

    @State private var editor = HTMLEditorModel()
    @State private var allowsBlocked = false
    @State private var isDiscarding = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Za **\(message.sender)**, sa \(message.toEmail ?? "istog naloga"), u istoj niti.")
                        .font(.footnote)
                        .foregroundStyle(Color.mutedText)
                    if let blocked = message.blocked {
                        BlockedNotice(blocked: blocked, isConfirmed: $allowsBlocked)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                Divider()
                HTMLEditor(model: editor, placeholder: "Tekst odgovora…")
            }
            .background(Color.page)
            .navigationTitle("Odgovor")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetBar(
                    confirm: "Pošalji",
                    isDisabled: editor.isEmpty || (message.blocked != nil && !allowsBlocked),
                    cancel: { if editor.isEmpty { dismiss() } else { isDiscarding = true } }
                ) {
                    if await app.run("replyToInboxMessage", message.id, editor.html, allowsBlocked) { dismiss() }
                }
            }
            .confirmationDialog("Odbaciti odgovor?", isPresented: $isDiscarding, titleVisibility: .visible) {
                Button("Odbaci", role: .destructive) { dismiss() }
            } message: {
                Text("Napisan tekst neće biti sačuvan.")
            }
        }
        .interactiveDismissDisabled(!editor.isEmpty)
        .task {
            try? await Task.sleep(for: .milliseconds(500))
            editor.focus()
        }
    }
}

struct BlockedNotice: View {
    let blocked: Blocked
    @Binding var isConfirmed: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label {
                Text(
                    (blocked.reason == "bounce" ? "Mejl na ovu adresu ne stiže."
                        : blocked.reason == "unsubscribe" ? "Ova osoba se odjavila od mejlova."
                        : "Ova adresa je ručno blokirana.")
                        + (blocked.since.map { " Na listi je od \(Format.date($0))" } ?? "")
                )
            } icon: {
                Image(systemName: "nosign")
            }
            .foregroundStyle(Tint.red.text)
            Toggle("Pošalji svejedno", isOn: $isConfirmed).fontWeight(.medium)
        }
        .font(.subheadline)
        .padding(12)
        .background(Tint.red.base.opacity(0.1), in: .rect(cornerRadius: 14, style: .continuous))
    }
}

// MARK: Sledeći follow up

private struct FollowUpCard: View {
    let followUp: LeadFollowUp
    let isImportant: Bool
    let schedule: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: "calendar.badge.clock").foregroundStyle(Color.mutedText)
                Text("Sledeći follow up").font(.subheadline.weight(.semibold))
                if followUp.nextStep <= followUp.totalSteps {
                    Text("korak \(followUp.nextStep) od \(followUp.totalSteps)")
                        .font(.footnote).foregroundStyle(Color.mutedText)
                }
            }
            if let next = followUp.nextSendAt {
                Text("Najranije \(next)").font(.subheadline).monospacedDigit()
            }
            if let note = followUp.note {
                Text(note).font(.footnote).foregroundStyle(Color.mutedText)
            }
            if followUp.canSchedule {
                Button("Izaberi datum", systemImage: "calendar", action: schedule).buttonStyle(.action(.outline))
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(isImportant ? Tint.amber.base.opacity(0.08) : .card, in: .rect(cornerRadius: 18, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .strokeBorder(isImportant ? Tint.amber.base.opacity(0.4) : .line)
        }
    }
}

private struct FollowUpSheet: View {
    let messageId: Int
    let followUp: LeadFollowUp

    @State private var date: Date

    init(messageId: Int, followUp: LeadFollowUp) {
        self.messageId = messageId
        self.followUp = followUp
        let first = Format.day(followUp.minDate) ?? .now
        _date = State(initialValue: first.addingTimeInterval(7 * 86_400))
    }

    var body: some View {
        let first = Format.day(followUp.minDate) ?? .now
        FormSheet(title: "Sledeći follow up", confirm: "Zakaži") {
            await AppModel.shared.run("scheduleInboxFollowUp", messageId, Format.isoDay(date))
        } content: {
            Section {
                QuickDates(options: [("+1 nedelja", 7), ("+2 nedelje", 14), ("+1 mesec", 30)], from: first, date: $date)
                DayPicker("Datum", selection: $date, from: first)
            } footer: {
                Text("Follow up ide izabranog dana čim se otvori vreme slanja kampanje (ili prvog sledećeg dana za slanje). Ostali koraci posle njega idu po rasporedu.")
            }
        }
        .presentationDetents([.large])
    }
}

/// Kalendar po beogradskom vremenu
struct DayPicker: View {
    let title: String
    @Binding var selection: Date
    var from: Date?

    init(_ title: String, selection: Binding<Date>, from: Date? = nil) {
        self.title = title
        _selection = selection
        self.from = from
    }

    var body: some View {
        Group {
            if let from {
                DatePicker(title, selection: $selection, in: from..., displayedComponents: .date)
            } else {
                DatePicker(title, selection: $selection, displayedComponents: .date)
            }
        }
        .datePickerStyle(.graphical)
        .environment(\.calendar, Format.calendar)
        .environment(\.timeZone, Format.calendar.timeZone)
        .environment(\.locale, Locale(identifier: "sr_Latn_RS"))
    }
}

struct QuickDates: View {
    let options: [(String, Int)]
    let from: Date
    @Binding var date: Date

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(options, id: \.0) { title, days in
                    let target = from.addingTimeInterval(Double(days) * 86_400)
                    FilterPill(title: title, isOn: Format.isoDay(target) == Format.isoDay(date)) { date = target }
                }
            }
        }
        .scrollIndicators(.hidden)
    }
}

/// Status koji se menja dodirom, kao na sajtu
struct StatusMenu: View {
    let status: String?
    var pending = false
    let change: (String) async -> Void

    var body: some View {
        Menu {
            ForEach(Status.all, id: \.self) { item in
                Button {
                    Task { await change(item) }
                } label: {
                    if item == (status?.filled ?? Status.none) {
                        Label(item, systemImage: "checkmark")
                    } else {
                        Text(item)
                    }
                }
            }
        } label: {
            StatusBadge(status: status, pending: pending, showsMenu: true)
        }
        .buttonStyle(.plain)
    }
}
