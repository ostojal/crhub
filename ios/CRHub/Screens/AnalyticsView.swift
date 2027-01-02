import SwiftUI

struct HomeView: View {
    private let app = AppModel.shared

    @State private var screen = Screen<HomeData>("pocetna")

    var body: some View {
        CardScroll {
            VStack(alignment: .leading, spacing: 4) {
                Text("Zdravo\(firstName.map { ", \($0)" } ?? "")!").font(.title2.bold())
                Text(["Uloga: \(app.role.label)", app.session?.project.map { "Projekat: \($0.name)" }].compactMap { $0 }.joined(separator: " · "))
                    .font(.subheadline).foregroundStyle(Color.mutedText)
            }
            if app.session?.project == nil {
                Card(title: "Nema aktivnog projekta", symbol: "folder.badge.questionmark") {
                    Text("Vrati neki projekat iz arhive ili napravi nov na strani Projekti. Ostale strane do tada ne mogu da se prikažu.")
                        .font(.subheadline)
                    if app.isAdmin {
                        Button("Otvori projekte") { app.push(.page(.projects)) }.buttonStyle(.action(.primary))
                    }
                }
            }
            if let data = screen.value {
                if let tiles = data.tiles {
                    TileGrid {
                        ForEach(tiles, id: \.self) { StatTile(label: $0.label, value: Format.number($0.value)) }
                    }
                }
                if let team = data.team { TeamSection(rows: team) }
                if let stats = data.stats {
                    Text("Moja analitika").font(.title3.bold()).padding(.top, 6)
                    UserStatsContent(stats: stats)
                }
            } else if app.session?.project != nil {
                LoadState(error: screen.error) { await screen.load() }.frame(minHeight: 240)
            }
        }
        .navigationTitle("Početna")
        .live(screen)
    }

    private var firstName: String? {
        app.me?.fullName?.filled?.split(separator: " ").first.map(String.init)
    }
}

struct AnalyticsView: View {
    private let app = AppModel.shared

    @State private var screen = Screen<Analytics>("analitika")

    var body: some View {
        Group {
            if let data = screen.value {
                CardScroll {
                    if let categories = data.byCategory {
                        Card(title: "Kontaktirani partneri po kategoriji", symbol: "chart.bar") {
                            if categories.allSatisfy({ $0.count == 0 }) {
                                Text("Još nije poslat nijedan mejl iz aplikacije.").font(.subheadline).foregroundStyle(Color.mutedText)
                            } else {
                                BarList(items: categories)
                            }
                        }
                    }
                    if let stats = data.stats {
                        if app.isManager { Text("Moja analitika").font(.title3.bold()).padding(.top, 6) }
                        UserStatsContent(stats: stats)
                    }
                    if let team = data.team { TeamSection(rows: team) }
                    if let templates = data.templates {
                        OutreachSection(
                            title: "Uspešnost šablona",
                            text: "Mejlovi poslati iz aplikacije, po šablonu iz kog su napisani. Odgovor se računa po kontaktu, ne po mejlu.",
                            empty: "Još nije poslat nijedan mejl iz aplikacije.", rows: templates
                        )
                    }
                    if let campaigns = data.campaigns {
                        OutreachSection(title: "Uspešnost kampanja", text: nil, empty: "Još nijedna kampanja nije poslala mejl.", rows: campaigns)
                    }
                }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationTitle(app.isManager ? "Analitika" : "Moja analitika")
        .live(screen)
    }
}

struct UserStatsView: View {
    let name: String

    @State private var screen: Screen<Analytics>

    init(userId: Int, name: String) {
        self.name = name
        _screen = State(initialValue: Screen("analitika", ["user": "\(userId)"]))
    }

    var body: some View {
        Group {
            if let stats = screen.value?.stats {
                CardScroll { UserStatsContent(stats: stats) }
            } else {
                LoadState(error: screen.error) { await screen.load() }
            }
        }
        .navigationTitle(name)
        .navigationBarTitleDisplayMode(.inline)
        .live(screen)
    }
}

// MARK: Delovi

struct UserStatsContent: View {
    private static let preview = 8

    let stats: UserStats
    private let app = AppModel.shared

    @State private var showsAll = false

    var body: some View {
        TileGrid {
            StatTile(label: "Dodeljeni kontakti", value: Format.number(stats.assignedTotal))
            StatTile(label: "Kontaktirano (različitih)", value: Format.number(stats.contactedCount))
            StatTile(label: "Poslati mejlovi (iz aplikacije)", value: Format.number(stats.sentEmails))
            StatTile(label: "Poslato follow-upova", value: Format.number(stats.followUpsSent))
            StatTile(label: "Ručno evidentirano", value: Format.number(stats.manualLogs))
            StatTile(label: "Poslednjih 30 dana", value: Format.number(stats.last30Days))
        }
        bars("Interakcije po tipu", stats.byType)
        bars("Statusi dodeljenih kontakata", stats.byStatus)
        bars("Kontaktirani partneri po kategoriji", stats.byCategory)
        Card(title: showsAll ? "Sve interakcije" : "Poslednje interakcije", symbol: "clock.arrow.circlepath") {
            if stats.recent.isEmpty {
                Text("Još nema evidentiranih kontaktiranja.").font(.subheadline).foregroundStyle(Color.mutedText)
            }
            Rows(data: showsAll ? stats.recent : Array(stats.recent.prefix(Self.preview))) { item in
                Button {
                    if let contact = item.contactId { app.push(.contact(contact)) }
                } label: {
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.contactName?.filled ?? "Obrisan kontakt").font(.subheadline.weight(.medium)).lineLimit(1)
                            Text([Format.dateTime(item.createdAt), item.company?.filled].compactMap { $0 }.joined(separator: " · "))
                                .font(.caption).foregroundStyle(Color.mutedText).lineLimit(1)
                        }
                        Spacer(minLength: 4)
                        Badge(text: item.type.flatMap(InteractionType.init(rawValue:))?.label ?? "Nepoznato", look: .secondary)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .disabled(item.contactId == nil)
            }
            if stats.recent.count > Self.preview {
                Button(showsAll ? "Prikaži manje" : "Prikaži sve (još \(stats.recent.count - Self.preview))") {
                    withAnimation(.snappy) { showsAll.toggle() }
                }
                .buttonStyle(.action(.outline))
            }
        }
    }

    private func bars(_ title: String, _ items: [LabelCount]) -> some View {
        Card(title: title, symbol: "chart.bar") {
            if items.allSatisfy({ $0.count == 0 }) {
                Text("Nema podataka.").font(.subheadline).foregroundStyle(Color.mutedText)
            } else {
                BarList(items: items)
            }
        }
    }
}

private struct TeamSection: View {
    let rows: [TeamRow]
    private let app = AppModel.shared

    var body: some View {
        Text("Tim").font(.title3.bold()).padding(.top, 6)
        ForEach(rows) { row in
            Button { app.push(.userStats(row.userId, row.name)) } label: {
                Card {
                    HStack(spacing: 10) {
                        Initials(name: row.name, size: 38)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(row.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                            Text(row.lastActivity.map { "Aktivnost: \(Format.dateTime($0))" } ?? "Još nema aktivnosti")
                                .font(.caption).foregroundStyle(Color.mutedText)
                        }
                        Spacer(minLength: 4)
                        RoleBadge(role: row.role.flatMap(Role.init(rawValue:)))
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.mutedText)
                    }
                    Numbers(items: [
                        ("Dodeljeno", "\(row.assigned)"), ("Kontaktirano", "\(row.contacted)"), ("Poslato mejlova", "\(row.sent)"),
                        ("Od toga follow up", "\(row.followUpsSent)"), ("Odgovorilo", "\(row.replied)"),
                    ])
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
        }
        if rows.isEmpty { Text("Još niko nema pristup aplikaciji.").font(.subheadline).foregroundStyle(Color.mutedText) }
    }
}

private struct OutreachSection: View {
    /// Ispod ovoliko kontakata procenat ne znači ništa (1 od 2 = 50%)
    private static let minimum = 10

    private struct Entry: Identifiable {
        let id: String
        let row: OutreachRow
    }

    let title: String
    let text: String?
    let empty: String
    let rows: [OutreachRow]

    private let app = AppModel.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.title3.bold())
            if let text { Text(text).font(.footnote).foregroundStyle(Color.mutedText) }
        }
        .padding(.top, 6)
        if rows.isEmpty { Text(empty).font(.subheadline).foregroundStyle(Color.mutedText) }
        // Šablon i kampanja mogu da imaju isti ključ
        ForEach(rows.map { Entry(id: "\(title)/\($0.key)", row: $0) }) { entry in
            let row = entry.row
            let campaign = row.href.flatMap { $0.split(separator: "/").last }.flatMap { Int($0) }
            Button {
                if let campaign { app.push(.campaign(campaign)) }
            } label: {
                Card {
                    HStack {
                        Text(row.name).font(.subheadline.weight(.semibold)).multilineTextAlignment(.leading)
                        Spacer(minLength: 4)
                        if campaign != nil {
                            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.mutedText)
                        }
                    }
                    Numbers(items: [
                        ("Odgovorilo", share(row.replied, row.contacts)), ("Kontakata", "\(row.contacts)"), ("Poslato mejlova", "\(row.sent)"),
                        row.opened.map { ("Otvorilo", share($0, row.contacts)) }, ("Neisporučeno", share(row.bounced, row.contacts)),
                    ].compactMap { $0 })
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .allowsHitTesting(campaign != nil)
        }
    }

    private func share(_ part: Int, _ whole: Int) -> String {
        whole >= Self.minimum ? "\(part) (\(Rate.text(part, whole)))" : "\(part)"
    }
}

/// Mali brojevi u tri kolone
private struct Numbers: View {
    let items: [(String, String)]

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), alignment: .topLeading), count: 3), alignment: .leading, spacing: 10) {
            ForEach(items, id: \.0) { item in
                VStack(alignment: .leading, spacing: 1) {
                    Text(item.0).font(.caption2).foregroundStyle(Color.mutedText)
                    Text(item.1).font(.subheadline.weight(.medium)).monospacedDigit()
                }
            }
        }
    }
}
