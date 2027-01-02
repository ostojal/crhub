import SwiftUI
import UIKit

extension Color {
    init(light: UInt32, dark: UInt32, lightAlpha: Double = 1, darkAlpha: Double = 1) {
        self.init(uiColor: UIColor { traits in
            let isDark = traits.userInterfaceStyle == .dark
            let hex = isDark ? dark : light
            return UIColor(
                red: CGFloat(hex >> 16 & 0xFF) / 255,
                green: CGFloat(hex >> 8 & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255,
                alpha: isDark ? darkAlpha : lightAlpha
            )
        })
    }

    // Iste boje kao na sajtu (app/globals.css)
    static let page = Color("Background")
    static let card = Color(light: 0xFFFFFF, dark: 0x18181B)
    static let line = Color(light: 0xE4E4E7, dark: 0xFFFFFF, darkAlpha: 0.1)
    static let muted = Color(light: 0xF4F4F5, dark: 0x27272A)
    static let mutedText = Color(light: 0x71717B, dark: 0x9F9FA9)
    static let primaryFill = Color(light: 0x1447E6, dark: 0x2B5BEA)
    static let danger = Color(light: 0xE7000B, dark: 0xFF6467)
}

/// Boje oznaka. Svaka ima punu nijansu i čitljivu boju teksta za obe teme.
enum Tint: String {
    case slate, green, orange, teal, sky, amber, emerald, red, rose, indigo, violet, pink, lime, cyan, yellow
    case primary

    var base: Color {
        switch self {
        case .slate: Color(light: 0x62748E, dark: 0x62748E)
        case .green: Color(light: 0x00C950, dark: 0x00C950)
        case .orange: Color(light: 0xFF6900, dark: 0xFF6900)
        case .teal: Color(light: 0x00BBA7, dark: 0x00BBA7)
        case .sky: Color(light: 0x00A6F4, dark: 0x00A6F4)
        case .amber: Color(light: 0xFE9A00, dark: 0xFE9A00)
        case .emerald: Color(light: 0x00BC7D, dark: 0x00BC7D)
        case .red: Color(light: 0xFB2C36, dark: 0xFB2C36)
        case .rose: Color(light: 0xFF2056, dark: 0xFF2056)
        case .indigo: Color(light: 0x615FFF, dark: 0x615FFF)
        case .violet: Color(light: 0x8E51FF, dark: 0x8E51FF)
        case .pink: Color(light: 0xF6339A, dark: 0xF6339A)
        case .lime: Color(light: 0x7CCF00, dark: 0x7CCF00)
        case .cyan: Color(light: 0x00B8DB, dark: 0x00B8DB)
        case .yellow: Color(light: 0xF0B100, dark: 0xF0B100)
        case .primary: .accentColor
        }
    }

    var text: Color {
        switch self {
        case .slate: Color(light: 0x45556C, dark: 0xCAD5E2)
        case .green: Color(light: 0x008236, dark: 0x05DF72)
        case .orange: Color(light: 0xCA3500, dark: 0xFF8904)
        case .teal: Color(light: 0x00786F, dark: 0x00D5BE)
        case .sky: Color(light: 0x0069A8, dark: 0x00BCFF)
        case .amber: Color(light: 0xBB4D00, dark: 0xFFB900)
        case .emerald: Color(light: 0x007A55, dark: 0x00D492)
        case .red: Color(light: 0xC10007, dark: 0xFF6467)
        case .rose: Color(light: 0xC70036, dark: 0xFF637E)
        case .indigo: Color(light: 0x432DD7, dark: 0x7C86FF)
        case .violet: Color(light: 0x7008E7, dark: 0xA684FF)
        case .pink: Color(light: 0xC6005C, dark: 0xFB64B6)
        case .lime: Color(light: 0x497D00, dark: 0x9AE600)
        case .cyan: Color(light: 0x007595, dark: 0x00D3F2)
        case .yellow: Color(light: 0xA65F00, dark: 0xFDC700)
        case .primary: .accentColor
        }
    }
}

// MARK: Značenja

enum Status {
    static let all = [
        "Nije kontaktiran", "Poslato", "Poslati follow up", "Poslat follow up", "Neuspelo",
        "Dobijen odgovor", "Na čekanju", "Prihvaćeno", "Odbijeno",
    ]
    static let none = "Nije kontaktiran"

    /// Zakazan mejl već pomera status na „Poslato”, pa se dok ne ode kaže „Zakazano”
    static func label(_ status: String?, pending: Bool) -> String {
        guard let status = status?.filled else { return none }
        return pending && (status == "Poslato" || status == "Poslat follow up") ? "Zakazano" : status
    }

    static func tint(_ label: String) -> Tint {
        switch label {
        case "Poslato": .green
        case "Poslati follow up": .orange
        case "Poslat follow up": .teal
        case "Dobijen odgovor": .sky
        case "Na čekanju": .amber
        case "Prihvaćeno": .emerald
        case "Odbijeno": .red
        case "Neuspelo": .rose
        case "Zakazano": .indigo
        default: .slate
        }
    }

    static func isContacted(_ status: String?) -> Bool {
        guard let status = status?.filled else { return false }
        return status != none && status != "Neuspelo"
    }
}

enum Stage: String, CaseIterable, Identifiable {
    case potential, contacted, negotiation, won, lost

    var id: String { rawValue }
    var label: String {
        switch self {
        case .potential: "Potencijalni"
        case .contacted: "Kontaktirani"
        case .negotiation: "U pregovorima"
        case .won: "Dogovoreno"
        case .lost: "Odbijeno"
        }
    }
    var tint: Tint {
        switch self {
        case .potential: .slate
        case .contacted: .green
        case .negotiation: .amber
        case .won: .emerald
        case .lost: .red
        }
    }
}

enum InteractionType: String, CaseIterable, Identifiable {
    case email, poziv, linkedin, beleska

    var id: String { rawValue }
    var label: String {
        switch self {
        case .email: "Email"
        case .poziv: "Poziv"
        case .linkedin: "LinkedIn"
        case .beleska: "Beleška"
        }
    }
    var symbol: String {
        switch self {
        case .email: "envelope"
        case .poziv: "phone"
        case .linkedin: "link"
        case .beleska: "note.text"
        }
    }
}

enum InboxLabel: String, CaseIterable, Identifiable {
    case interested, meeting, later
    case notInterested = "not_interested"
    case wrongPerson = "wrong_person"
    case outOfOffice = "out_of_office"

    var id: String { rawValue }
    var label: String {
        switch self {
        case .interested: "Zainteresovan"
        case .meeting: "Sastanak zakazan"
        case .later: "Javiti se kasnije"
        case .notInterested: "Nije zainteresovan"
        case .wrongPerson: "Pogrešna osoba"
        case .outOfOffice: "Van kancelarije"
        }
    }
}

enum BlockReason {
    static func badge(_ reason: String) -> String {
        switch reason {
        case "bounce": "Mejl ne stiže"
        case "unsubscribe": "Odjavljen"
        default: "Blokirana adresa"
        }
    }

    static func label(_ reason: String) -> String {
        switch reason {
        case "bounce": "Neisporučivo"
        case "unsubscribe": "Odjava"
        default: "Ručno"
        }
    }
}
