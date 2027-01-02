import SwiftUI

struct ContactView: View {
    let id: Int

    private let app = AppModel.shared

    @State private var screen: Screen<ContactDetail>
    @State private var sheet: ContactSheet?
    @State private var openEmail: EmailRef?
    @State private var editingTask: TaskItem?
    @State private var showsAudit = false
    @Environment(\.openURL) private var openURL

    init(id: Int) {
        self.id = id
        _screen = State(initialValue: Screen("kontakt", ["id": "\(id)"]))
    }

    var body: some View {
        Group {
            if let detail = screen.value {
                content(detail)
            } else {
                LoadState(error: screen.error) { await screen.load() }.background(Color.page)
            }
        }
        .navigationTitle(screen.value?.contact.name ?? "Kontakt")
        .live(screen)
        .contactSheets($sheet)
        .sheet(item: $openEmail) { EmailPreview(id: $0.id) }
        .sheet(item: $editingTask) { TaskForm(task: $0) }
    }

    private func content(_ detail: ContactDetail) -> some View {
        let contact = detail.contact
        return CardScroll {
            header(contact, detail)
            if let deletedAt = detail.deletedAt {
                trash(contact, deletedAt, detail.deletedBy)
            } else {
                quickActions(contact)
            }

            Card(title: "Beleška", symbol: "note.text") {
                if let notes = contact.notes?.filled {
                    Text(notes).font(.subheadline).textSelection(.enabled)
                } else {
                    Text("Nema beleške.").font(.subheadline).foregroundStyle(Color.mutedText)
                }
                if app.isAdmin, detail.deletedAt == nil {
                    Button(contact.notes?.filled == nil ? "Dodaj belešku" : "Izmeni belešku", systemImage: "pencil") {
                        sheet = .note(contact)
                    }
                    .buttonStyle(.action(.outline))
                }
            }

            fields(contact)

            if detail.deletedAt == nil { tasks(detail) }

            Card(title: "Istorija kontaktiranja", symbol: "clock") {
                if detail.interactions.isEmpty {
                    Text("Još nije kontaktiran.").font(.subheadline).foregroundStyle(Color.mutedText)
                }
                Rows(data: detail.interactions) { interaction($0) }
            }

            Card(title: "Mejlovi", symbol: "envelope") {
                if detail.emails.isEmpty {
                    Text("Nema mejlova poslatih iz aplikacije.").font(.subheadline).foregroundStyle(Color.mutedText)
                }
                Rows(data: detail.emails) { email($0) }
            }

            if !detail.audit.isEmpty {
                Card {
                    DisclosureGroup(isExpanded: $showsAudit) {
                        Rows(data: detail.audit) { AuditRow(entry: $0) }.padding(.top, 12)
                    } label: {
                        Label("Istorija izmena", systemImage: "clock.arrow.circlepath")
                            .font(.headline)
                            .foregroundStyle(.primary)
                    }
                }
            }
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Radnje", systemImage: "ellipsis") {
                    if detail.deletedAt == nil {
                        ContactMenuItems(contact: contact, sheet: $sheet)
                        if let company = contact.company?.filled, app.isManager {
                            Divider()
                            Button("Otvori firmu", systemImage: "building.2") { app.push(.company(company)) }
                        }
                    }
                }
                .disabled(detail.deletedAt != nil)
            }
        }
    }

    private func header(_ contact: Contact, _ detail: ContactDetail) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 14) {
                Initials(name: contact.name, size: 60)
                VStack(alignment: .leading, spacing: 3) {
                    Text(contact.name).font(.title2.weight(.semibold))
                    if let subtitle = contact.subtitle.filled {
                        Text(subtitle).font(.subheadline).foregroundStyle(Color.mutedText)
                    }
                }
            }
            FlowLayout {
                if app.isManager, detail.deletedAt == nil {
                    StatusMenu(status: contact.status, pending: contact.emailPending ?? false) { status in
                        screen.value = screen.value?.with { $0.status = status }
                        if await !app.run("updateContactsStatus", [id], status) {
                            screen.value = screen.value?.with { $0.status = contact.status }
                        }
                    }
                } else {
                    StatusBadge(status: contact.status, pending: contact.emailPending ?? false)
                }
                CategoryBadge(value: contact.category)
                TagBadge(value: contact.interestTag)
                BlockedBadge(reason: contact.emailBlocked)
            }
            if let reason = contact.emailBlocked {
                Text(
                    (reason == "bounce" ? "Mejl na ovu adresu ne stiže" : reason == "unsubscribe"
                        ? "Ova osoba se odjavila od mejlova" : "Ova adresa je ručno blokirana")
                        + (detail.blockedSince.map { " (od \(Format.date($0)))" } ?? "")
                )
                .font(.footnote)
                .foregroundStyle(Tint.red.text)
            }
        }
        .padding(.vertical, 4)
    }

    private func quickActions(_ contact: Contact) -> some View {
        GlassEffectContainer(spacing: 10) {
            HStack(spacing: 10) {
                quick("Mejl", "envelope.fill", isOn: contact.email?.filled != nil) { sheet = .compose(contact.ref) }
                let phone = Format.phoneURL(contact.anyPhone)
                quick("Pozovi", "phone.fill", isOn: phone != nil) { if let phone { openURL(phone) } }
                quick("Evidentiraj", "checkmark.bubble.fill", isOn: true) { sheet = .log([contact.ref]) }
                quick("Zadatak", "checklist", isOn: true) { sheet = .task(contact.ref) }
            }
        }
    }

    private func quick(_ title: String, _ symbol: String, isOn: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: symbol).font(.title3).frame(height: 24)
                Text(title).font(.caption.weight(.medium)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(Color.accentColor)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 10)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.tint(Color.accentColor.opacity(0.08)).interactive(), in: .rect(cornerRadius: 18))
        .opacity(isOn ? 1 : 0.4)
        .disabled(!isOn)
    }

    private func trash(_ contact: Contact, _ date: Date, _ who: String?) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Note(
                text: "Kontakt je u korpi od \(Format.dateTime(date))\(who.map { " (\($0))" } ?? "").",
                tint: .red, symbol: "trash"
            )
            AsyncButton("Vrati iz korpe", systemImage: "arrow.uturn.backward") {
                await app.run("restoreDeletedContacts", [contact.id])
            }
            .buttonStyle(.action(.outline))
        }
    }

    private func fields(_ contact: Contact) -> some View {
        Card(title: "Podaci", symbol: "person.text.rectangle") {
            if let company = contact.company?.filled {
                if app.isManager {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Kompanija").font(.caption).foregroundStyle(Color.mutedText)
                        Button(company) { app.push(.company(company)) }.font(.subheadline)
                    }
                } else {
                    Field(label: "Kompanija", value: company)
                }
            }
            Field(label: "Pozicija", value: contact.jobTitle)
            Field(label: "Grad", value: contact.city)
            Field(label: "Email", value: contact.email)
            Field(label: "Mobilni", value: Format.phone(contact.mobilePhone), url: Format.phoneURL(contact.mobilePhone))
            Field(label: "Telefon", value: Format.phone(contact.phone), url: Format.phoneURL(contact.phone))
            Field(label: "Dodeljeno", value: contact.assigneeName ?? "Nije dodeljen")
        }
    }

    private func tasks(_ detail: ContactDetail) -> some View {
        Card(title: "Zadaci", symbol: "checklist") {
            if detail.tasks.open.isEmpty {
                Text("Nema otvorenih zadataka za ovaj kontakt.").font(.subheadline).foregroundStyle(Color.mutedText)
            }
            Rows(data: detail.tasks.open + detail.tasks.done.prefix(3)) { task in
                TaskRow(task: task, today: detail.today, showsContact: false, showsPerson: true) { editingTask = task }
            }
            Button("Novi zadatak", systemImage: "plus") { sheet = .task(detail.contact.ref) }
                .buttonStyle(.action(.outline))
        }
    }

    private func interaction(_ item: ContactDetail.Interaction) -> some View {
        let type = item.type.flatMap(InteractionType.init)
        return HStack(alignment: .top, spacing: 12) {
            SymbolTile(symbol: type?.symbol ?? "bubble", tint: type == .beleska ? .amber : .primary, size: 34)
            VStack(alignment: .leading, spacing: 3) {
                Text(type?.label ?? item.type ?? "Kontaktiranje").font(.subheadline.weight(.medium))
                if let notes = item.notes?.filled {
                    Text(notes).font(.subheadline).textSelection(.enabled)
                }
                Text("\(Format.dateTime(item.createdAt)) · \(item.who)").font(.caption).foregroundStyle(Color.mutedText)
            }
            Spacer(minLength: 0)
            if item.canEdit {
                Menu {
                    ForEach(InteractionType.allCases.filter { $0 != type }) { other in
                        Button(other == .beleska ? "Prebaci u belešku" : "Prebaci u: \(other.label)", systemImage: other.symbol) {
                            Task { await app.run("setInteractionType", item.id, other.rawValue) }
                        }
                    }
                    Divider()
                    Menu("Obriši unos", systemImage: "trash") {
                        Button("Obriši zauvek", role: .destructive) {
                            Task { await app.run("deleteInteraction", item.id) }
                        }
                    }
                } label: {
                    Image(systemName: "ellipsis").foregroundStyle(Color.mutedText).frame(width: 36, height: 36)
                        .contentShape(.rect)
                }
                .accessibilityLabel("Radnje za unos")
            }
        }
    }

    private func email(_ item: ContactDetail.Email) -> some View {
        Button {
            openEmail = EmailRef(id: item.id)
        } label: {
            VStack(alignment: .leading, spacing: 5) {
                Text(item.subject.filled ?? "(bez naslova)").font(.subheadline.weight(.medium)).multilineTextAlignment(.leading)
                HStack(spacing: 8) {
                    EmailStatusBadge(status: item.status)
                    Text(Format.dateTime(item.sentAt ?? item.scheduledAt)).monospacedDigit()
                    Text(item.senderName).lineLimit(1)
                }
                .font(.caption)
                .foregroundStyle(Color.mutedText)
                if let error = item.error?.filled {
                    Text(error).font(.caption).foregroundStyle(Color.danger).multilineTextAlignment(.leading)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(!item.canOpen)
    }
}

struct EmailRef: Identifiable, Hashable {
    let id: Int
}

private extension ContactDetail {
    /// Izmena koja se vidi odmah, pre odgovora servera
    func with(_ edit: (inout Contact) -> Void) -> ContactDetail {
        var contact = contact
        edit(&contact)
        return ContactDetail(
            contact: contact, blockedSince: blockedSince, deletedAt: deletedAt, deletedBy: deletedBy,
            interactions: interactions, emails: emails, tasks: tasks, audit: audit, team: team, today: today
        )
    }
}

/// Jedan red istorije izmena
struct AuditRow: View {
    let entry: AuditEntry
    var showsSubject = false

    private let app = AppModel.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(entry.title).font(.subheadline.weight(.medium))
            if showsSubject, let subject = entry.subject?.filled {
                if let contact = entry.contactId {
                    Button(subject) { app.push(.contact(contact)) }.font(.subheadline).multilineTextAlignment(.leading)
                } else {
                    Text(subject).font(.subheadline)
                }
            }
            ForEach(entry.lines, id: \.self) { Text($0).font(.footnote).foregroundStyle(Color.mutedText) }
            ForEach(entry.changes, id: \.self) { change in
                Text("\(Text("\(change.label): \(change.from ?? "prazno") → ").foregroundStyle(Color.mutedText))\(Text(change.to ?? "prazno"))")
                    .font(.footnote)
            }
            Text("\(Format.dateTime(entry.createdAt)) · \(entry.actor)").font(.caption).foregroundStyle(Color.mutedText)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
