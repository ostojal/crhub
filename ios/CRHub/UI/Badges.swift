import SwiftUI

/// Pilula kao na sajtu: blaga boja, tanak okvir, tamniji tekst.
struct Badge: View {
    enum Look: Equatable {
        case tint(Tint)
        case solid(Color)
        case primary, secondary, outline, destructive
    }

    let text: String
    var look: Look = .secondary
    var symbol: String?

    var body: some View {
        HStack(spacing: 4) {
            if let symbol { Image(systemName: symbol).imageScale(.small) }
            Text(text).lineLimit(1)
        }
        .font(.caption.weight(.medium))
        .foregroundStyle(foreground)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(background, in: .capsule)
        .overlay { Capsule().strokeBorder(border, lineWidth: 1) }
        .fixedSize(horizontal: true, vertical: true)
    }

    private var foreground: Color {
        switch look {
        case .tint(let tint): tint.text
        case .solid, .primary: .white
        case .secondary, .outline: .primary
        case .destructive: .danger
        }
    }

    private var background: Color {
        switch look {
        case .tint(let tint): tint.base.opacity(0.13)
        case .solid(let color): color
        case .primary: .primaryFill
        case .secondary: .muted
        case .outline: .clear
        case .destructive: .danger.opacity(0.12)
        }
    }

    private var border: Color {
        switch look {
        case .tint(let tint): tint.base.opacity(0.32)
        case .outline: .line
        default: .clear
        }
    }
}

struct StatusBadge: View {
    let status: String?
    var pending = false
    var showsMenu = false

    var body: some View {
        let label = Status.label(status, pending: pending)
        HStack(spacing: 0) {
            Badge(
                text: label,
                look: label == "Neuspelo" ? .solid(Color(light: 0xC70036, dark: 0xEC003F)) : .tint(Status.tint(label)),
                symbol: showsMenu ? "chevron.up.chevron.down" : nil
            )
        }
        .accessibilityLabel("Status: \(label)")
    }
}

struct LabelBadge: View {
    let option: LabelOption

    var body: some View {
        Badge(text: option.label, look: .tint(Tint(rawValue: option.color) ?? .slate))
    }
}

/// Kategorija ili oznaka po vrednosti iz baze
struct CategoryBadge: View {
    let value: String?

    var body: some View {
        if let value = value?.filled {
            LabelBadge(option: AppModel.shared.categories.first { $0.value == value }
                ?? LabelOption(value: value, label: value, color: "slate"))
        }
    }
}

struct TagBadge: View {
    let value: String?

    var body: some View {
        if let value = value?.filled {
            LabelBadge(option: AppModel.shared.tags.first { $0.value == value }
                ?? LabelOption(value: value, label: value, color: "slate"))
        }
    }
}

struct BlockedBadge: View {
    let reason: String?

    var body: some View {
        if let reason {
            Badge(text: BlockReason.badge(reason), look: .tint(.red), symbol: "nosign")
        }
    }
}

struct StageBadge: View {
    let stage: String

    var body: some View {
        if let stage = Stage(rawValue: stage) { Badge(text: stage.label, look: .tint(stage.tint)) }
    }
}

struct RoleBadge: View {
    let role: Role?

    var body: some View {
        switch role {
        case .admin: Badge(text: "Administrator", look: .primary)
        case let role?: Badge(text: role.label)
        case nil: Badge(text: "Na čekanju", look: .tint(.amber))
        }
    }
}

struct EmailStatusBadge: View {
    let status: String

    var body: some View {
        switch status {
        case "scheduled": Badge(text: "Zakazan", look: .tint(.indigo), symbol: "clock")
        case "sending": Badge(text: "Šalje se")
        case "sent": Badge(text: "Poslat", look: .tint(.green))
        case "failed": Badge(text: "Neuspešan", look: .destructive)
        default: Badge(text: "Otkazan")
        }
    }
}

struct CampaignStatusBadge: View {
    let status: String

    static func label(_ status: String) -> String {
        switch status {
        case "active": "Aktivna"
        case "paused": "Pauzirana"
        case "completed": "Završena"
        default: "Nacrt"
        }
    }

    var body: some View {
        Badge(
            text: Self.label(status),
            look: status == "active" ? .primary : status == "draft" ? .outline : .secondary
        )
    }
}

enum LeadStatus: String, CaseIterable, Identifiable {
    case active, paused, completed, replied, bounced, unsubscribed, error

    var id: String { rawValue }
    var label: String {
        switch self {
        case .active: "U toku"
        case .paused: "Pauziran"
        case .completed: "Niz završen"
        case .replied: "Odgovorio"
        case .bounced: "Neisporučivo"
        case .unsubscribed: "Odjavljen"
        case .error: "Greška"
        }
    }
}

struct LeadStatusBadge: View {
    let status: String

    var body: some View {
        let status = LeadStatus(rawValue: status)
        let look: Badge.Look =
            switch status {
            case .replied: .primary
            case .bounced, .error: .destructive
            case .active: .outline
            default: .secondary
            }
        Badge(text: status?.label ?? self.status, look: look)
    }
}

struct InboxKindBadge: View {
    let kind: String

    var body: some View {
        switch kind {
        case "auto_reply": Badge(text: "Automatski odgovor")
        case "bounce": Badge(text: "Neisporučeno", look: .destructive)
        default: EmptyView()
        }
    }
}

struct InboxLabelBadge: View {
    let label: String?

    var body: some View {
        if let label = label.flatMap(InboxLabel.init) { Badge(text: label.label, look: .outline, symbol: "tag") }
    }
}

/// Oznake u redu koji se prelama kad ih je više
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        arrange(subviews, width: proposal.width ?? .infinity).size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let frames = arrange(subviews, width: bounds.width).frames
        for (subview, frame) in zip(subviews, frames) {
            subview.place(
                at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY),
                proposal: ProposedViewSize(frame.size)
            )
        }
    }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> (size: CGSize, frames: [CGRect]) {
        var frames: [CGRect] = []
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, widest: CGFloat = 0
        for subview in subviews {
            var size = subview.sizeThatFits(.unspecified)
            size.width = min(size.width, width)
            // Prazan prikaz (npr. kontakt bez oznake) ne sme da ostavi razmak
            guard size.width > 0, size.height > 0 else {
                frames.append(CGRect(x: x, y: y, width: 0, height: 0))
                continue
            }
            if x > 0, x + size.width > width {
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            frames.append(CGRect(origin: CGPoint(x: x, y: y), size: size))
            x += size.width + spacing
            widest = max(widest, x - spacing)
            rowHeight = max(rowHeight, size.height)
        }
        return (CGSize(width: widest, height: y + rowHeight), frames)
    }
}
