import SwiftUI
import UIKit

// MARK: Kartica

struct Card<Content: View>: View {
    var title: String?
    var symbol: String?
    var padding: CGFloat = 16
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let title {
                HStack(spacing: 8) {
                    if let symbol {
                        Image(systemName: symbol).font(.subheadline).foregroundStyle(Color.mutedText)
                    }
                    Text(title).font(.headline)
                }
                .accessibilityAddTraits(.isHeader)
            }
            content
        }
        .padding(padding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.card, in: .rect(cornerRadius: 18, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.line, lineWidth: 1) }
    }
}

/// Redovi kartice razdvojeni linijom
struct Rows<Data: RandomAccessCollection, Row: View>: View where Data.Element: Identifiable {
    let data: Data
    @ViewBuilder var row: (Data.Element) -> Row

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(data.enumerated()), id: \.element.id) { index, element in
                if index > 0 { Divider().overlay(Color.line) }
                row(element)
                    .padding(.top, index == 0 ? 0 : 12)
                    .padding(.bottom, index == data.count - 1 ? 0 : 12)
            }
        }
    }
}

struct Note: View {
    let text: String
    var tint: Tint = .slate
    var symbol = "info.circle"

    var body: some View {
        Label {
            Text(text).font(.subheadline)
        } icon: {
            Image(systemName: symbol)
        }
        .foregroundStyle(tint.text)
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(tint.base.opacity(0.1), in: .rect(cornerRadius: 14, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(tint.base.opacity(0.28)) }
    }
}

struct Field: View {
    let label: String
    let value: String?
    var url: URL?

    var body: some View {
        if let value = value?.filled {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption).foregroundStyle(Color.mutedText)
                if let url {
                    Link(value, destination: url).font(.subheadline)
                } else {
                    Text(value).font(.subheadline).textSelection(.enabled)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contextMenu {
                Button("Kopiraj", systemImage: "doc.on.doc") {
                    UIPasteboard.general.string = value
                    Toast.show("Kopirano.")
                }
            }
        }
    }
}

// MARK: Brojke

struct StatTile: View {
    let label: String
    let value: String
    var detail: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.footnote)
                .foregroundStyle(Color.mutedText)
                .lineLimit(2, reservesSpace: true)
            Text(value)
                .font(.title.weight(.semibold))
                .monospacedDigit()
                .contentTransition(.numericText())
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            if let detail {
                Text(detail).font(.caption).foregroundStyle(Color.mutedText)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.card, in: .rect(cornerRadius: 18, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.line, lineWidth: 1) }
        .accessibilityElement(children: .combine)
    }
}

struct TileGrid<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
            content
        }
    }
}

struct BarList: View {
    let items: [LabelCount]
    var tint: (String) -> Color = { _ in .primaryFill }

    var body: some View {
        let most = max(items.map(\.count).max() ?? 1, 1)
        if items.isEmpty {
            Text("Nema podataka.").font(.subheadline).foregroundStyle(Color.mutedText)
        }
        ForEach(items, id: \.self) { item in
            VStack(alignment: .leading, spacing: 5) {
                HStack {
                    Text(item.label)
                    Spacer()
                    Text(Format.number(item.count)).monospacedDigit().foregroundStyle(Color.mutedText)
                }
                .font(.subheadline)
                ProgressBar(value: Double(item.count) / Double(most), color: tint(item.label))
            }
            .accessibilityElement(children: .combine)
        }
    }
}

struct ProgressBar: View {
    let value: Double
    var color: Color = .primaryFill

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.muted)
                if value > 0 { Capsule().fill(color).frame(width: max(6, proxy.size.width * min(value, 1))) }
            }
        }
        .frame(height: 6)
        .accessibilityHidden(true)
    }
}

// MARK: Filteri

struct FilterPill: View {
    let title: String
    var count: Int?
    let isOn: Bool
    let action: () -> Void

    var body: some View {
        Button {
            withAnimation(.snappy(duration: 0.2), action)
        } label: {
            HStack(spacing: 6) {
                Text(title)
                if let count {
                    Text(Format.number(count)).monospacedDigit().opacity(0.7)
                }
            }
            .font(.subheadline.weight(.medium))
            .foregroundStyle(isOn ? Color.white : .primary)
            .padding(.horizontal, 14)
            .frame(height: 34)
            .background(isOn ? Color.primaryFill : Color.card, in: .capsule)
            .overlay { Capsule().strokeBorder(isOn ? Color.clear : .line, lineWidth: 1) }
            .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

/// Padajući filter u istom redu sa pilulama
struct FilterMenu<Content: View>: View {
    let title: String
    let isOn: Bool
    @ViewBuilder var content: Content

    var body: some View {
        Menu {
            content
        } label: {
            HStack(spacing: 5) {
                Text(title).lineLimit(1)
                Image(systemName: "chevron.down").imageScale(.small).opacity(0.7)
            }
            .font(.subheadline.weight(.medium))
            .foregroundStyle(isOn ? Color.white : .primary)
            .padding(.horizontal, 14)
            .frame(height: 34)
            .background(isOn ? Color.primaryFill : Color.card, in: .capsule)
            .overlay { Capsule().strokeBorder(isOn ? Color.clear : .line, lineWidth: 1) }
        }
        .buttonStyle(.plain)
    }
}

struct PillRow<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) { content }.padding(.horizontal, 16).padding(.vertical, 6)
        }
        .scrollIndicators(.hidden)
    }
}

// MARK: Dugmad

struct ActionButtonStyle: ButtonStyle {
    enum Kind { case primary, outline, secondary, destructive }

    let kind: Kind
    var isWide = false

    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .foregroundStyle(foreground)
            .padding(.horizontal, 14)
            .frame(maxWidth: isWide ? .infinity : nil, minHeight: 40)
            .background(background, in: .capsule)
            .overlay { Capsule().strokeBorder(kind == .outline ? Color.line : .clear, lineWidth: 1) }
            .contentShape(.capsule)
            .opacity(isEnabled ? (configuration.isPressed ? 0.7 : 1) : 0.5)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.snappy(duration: 0.15), value: configuration.isPressed)
    }

    private var foreground: Color {
        switch kind {
        case .primary: .white
        case .destructive: .danger
        case .outline, .secondary: .primary
        }
    }

    private var background: Color {
        switch kind {
        case .primary: .primaryFill
        case .outline: .card
        case .secondary: .muted
        case .destructive: .danger.opacity(0.1)
        }
    }
}

extension ButtonStyle where Self == ActionButtonStyle {
    static func action(_ kind: ActionButtonStyle.Kind = .primary, wide: Bool = false) -> ActionButtonStyle {
        ActionButtonStyle(kind: kind, isWide: wide)
    }
}

/// Dugme koje dok radnja traje pokazuje da radi i ne prima drugi dodir.
struct AsyncButton<Label: View>: View {
    var role: ButtonRole?
    let action: () async -> Void
    @ViewBuilder var label: Label

    @State private var isRunning = false

    var body: some View {
        Button(role: role) {
            guard !isRunning else { return }
            isRunning = true
            Task {
                await action()
                isRunning = false
            }
        } label: {
            label
                .opacity(isRunning ? 0 : 1)
                .overlay { if isRunning { ProgressView() } }
        }
        .disabled(isRunning)
    }
}

extension AsyncButton where Label == SwiftUI.Label<Text, Image> {
    init(_ title: String, systemImage: String, role: ButtonRole? = nil, action: @escaping () async -> Void) {
        self.init(role: role, action: action) { SwiftUI.Label(title, systemImage: systemImage) }
    }
}

extension AsyncButton where Label == Text {
    init(_ title: String, role: ButtonRole? = nil, action: @escaping () async -> Void) {
        self.init(role: role, action: action) { Text(title) }
    }
}

// MARK: Stanja

/// Podaci, prvo učitavanje, prazno ili greška. Dok podataka ima, greška pri
/// osvežavanju se samo javi, a sadržaj ostaje.
struct LoadState: View {
    let error: String?
    let retry: () async -> Void

    var body: some View {
        if let error {
            ContentUnavailableView {
                Label("Nije učitano", systemImage: "wifi.exclamationmark")
            } description: {
                Text(error)
            } actions: {
                AsyncButton("Pokušaj ponovo", action: retry).buttonStyle(.glassProminent)
            }
        } else {
            ProgressView().controlSize(.large).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

struct EmptyNote: View {
    let title: String
    let symbol: String
    var text: String?

    var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: symbol)
        } description: {
            if let text { Text(text) }
        }
    }
}

struct Initials: View {
    let name: String
    var size: CGFloat = 42

    private var letters: String {
        name.split(separator: " ").prefix(2).compactMap(\.first).map { String($0) }.joined().uppercased()
    }

    private var tint: Tint {
        let tints: [Tint] = [.indigo, .teal, .orange, .pink, .violet, .sky, .emerald, .amber]
        // Ista osoba uvek ima istu boju (hashValue se menja pri svakom pokretanju)
        let sum = name.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) & 0xFFFF }
        return tints[sum % tints.count]
    }

    var body: some View {
        Text(letters.isEmpty ? "?" : letters)
            .font(.system(size: size * 0.36, weight: .semibold))
            .foregroundStyle(tint.text)
            .frame(width: size, height: size)
            .background(tint.base.opacity(0.15), in: .circle)
            .accessibilityHidden(true)
    }
}

struct SymbolTile: View {
    let symbol: String
    let tint: Tint
    var size: CGFloat = 38

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: size * 0.44, weight: .medium))
            .foregroundStyle(tint.text)
            .frame(width: size, height: size)
            .background(tint.base.opacity(0.14), in: .rect(cornerRadius: size * 0.28, style: .continuous))
            .accessibilityHidden(true)
    }
}

// MARK: Kostur ekrana

/// Ekran sa karticama jedna ispod druge
struct CardScroll<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) { content }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
        }
        .background(Color.page)
    }
}

extension View {
    /// Izgled redova na spiskovima: boja strane, tanka linija
    func plainRow() -> some View {
        listRowBackground(Color.page)
            .listRowSeparatorTint(.line)
            // Linija samo između redova, poravnata sa sadržajem
            .listRowSeparator(.hidden, edges: .top)
            .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
            .listRowInsets(EdgeInsets(top: 11, leading: 16, bottom: 11, trailing: 16))
    }

    func barRow() -> some View {
        listRowBackground(Color.page)
            .listRowSeparator(.hidden)
            .listRowInsets(EdgeInsets())
    }

    func pageList() -> some View {
        listStyle(.plain).scrollContentBackground(.hidden).background(Color.page)
    }
}

/// Zaglavlje prozora: odustani levo, sačuvaj desno
struct SheetBar: ToolbarContent {
    var confirm = "Sačuvaj"
    var isDisabled = false
    var cancel: (() -> Void)?
    let action: () async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var isRunning = false

    var body: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button("Odustani", systemImage: "xmark") { cancel?() ?? dismiss() }.disabled(isRunning)
        }
        ToolbarItem(placement: .confirmationAction) {
            Button {
                isRunning = true
                Task {
                    await action()
                    isRunning = false
                }
            } label: {
                if isRunning { ProgressView() } else { Text(confirm) }
            }
            .disabled(isDisabled || isRunning)
        }
    }
}

/// U redu liste sistem ikonu i tekst razmakne za celu kolonu; ovako stoje
/// jedno uz drugo, kao svuda drugde.
struct InlineLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) {
            configuration.icon
            configuration.title
        }
    }
}

extension LabelStyle where Self == InlineLabelStyle {
    static var inline: InlineLabelStyle { InlineLabelStyle() }
}

/// Obrazac u bojama sajta umesto sistemske sive
struct PageForm<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        Form { Group { content }.listRowBackground(Color.muted.opacity(0.7)) }
            .scrollContentBackground(.hidden)
            .background(Color.page)
    }
}

/// Prozor sa naslovom i poljima
struct FormSheet<Content: View>: View {
    let title: String
    var confirm = "Sačuvaj"
    var isDisabled = false
    /// Vraća da li je uspelo; tada se prozor zatvara
    let action: () async -> Bool
    @ViewBuilder var content: Content

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            PageForm { content }
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    SheetBar(confirm: confirm, isDisabled: isDisabled) { if await action() { dismiss() } }
                }
        }
    }
}

struct CloseButton: ToolbarContent {
    @Environment(\.dismiss) private var dismiss

    var body: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button("Zatvori", systemImage: "xmark") { dismiss() }
        }
    }
}
