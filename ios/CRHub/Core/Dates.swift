import Foundation

/// Trenuci sa servera: „2027-01-02T09:05:00.123456+00:00” ili „…Z”. Ručno, jer
/// sistemski formati traže tačno tri decimale, a baza ih šalje šest.
enum ISODate {
    static func parse(_ text: String) -> Date? {
        let bytes = Array(text.utf8)
        func number(_ start: Int, _ length: Int) -> Int? {
            guard start + length <= bytes.count else { return nil }
            var value = 0
            for byte in bytes[start..<start + length] {
                guard byte >= 48, byte <= 57 else { return nil }
                value = value * 10 + Int(byte - 48)
            }
            return value
        }
        guard bytes.count >= 19,
              let year = number(0, 4), let month = number(5, 2), let day = number(8, 2),
              let hour = number(11, 2), let minute = number(14, 2), let second = number(17, 2)
        else { return nil }

        var index = 19
        var fraction = 0.0
        if index < bytes.count, bytes[index] == UInt8(ascii: ".") {
            index += 1
            var scale = 0.1
            while index < bytes.count, bytes[index] >= 48, bytes[index] <= 57 {
                fraction += Double(bytes[index] - 48) * scale
                scale /= 10
                index += 1
            }
        }
        var offset = 0
        if index < bytes.count, bytes[index] == UInt8(ascii: "+") || bytes[index] == UInt8(ascii: "-") {
            let sign = bytes[index] == UInt8(ascii: "+") ? 1 : -1
            let hours = number(index + 1, 2) ?? 0
            let minutes = number(index + 4, 2) ?? number(index + 3, 2) ?? 0
            offset = sign * (hours * 3600 + minutes * 60)
        }

        let days = daysSince1970(year, month, day)
        return Date(timeIntervalSince1970:
            Double(days * 86_400 + hour * 3600 + minute * 60 + second - offset) + fraction)
    }

    /// Koliko je dana od 1.1.1970. (gregorijanski kalendar, bez vremenske zone)
    static func daysSince1970(_ year: Int, _ month: Int, _ day: Int) -> Int {
        let y = month <= 2 ? year - 1 : year
        let era = (y >= 0 ? y : y - 399) / 400
        let yearOfEra = y - era * 400
        let dayOfYear = (153 * (month + (month > 2 ? -3 : 9)) + 2) / 5 + day - 1
        let dayOfEra = yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear
        return era * 146_097 + dayOfEra - 719_468
    }

    static func string(_ date: Date) -> String {
        date.ISO8601Format()
    }
}

/// Isti prikaz kao na sajtu (lib/dates.ts): uvek po beogradskom vremenu.
enum Format {
    static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Belgrade") ?? .current
        calendar.locale = Locale(identifier: "sr_Latn_RS")
        calendar.firstWeekday = 2
        return calendar
    }()

    private static func parts(_ date: Date) -> DateComponents {
        calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
    }

    private static func two(_ value: Int?) -> String {
        String(format: "%02d", value ?? 0)
    }

    /// „31.12.2026.”
    static func date(_ date: Date) -> String {
        let p = parts(date)
        return "\(two(p.day)).\(two(p.month)).\(p.year ?? 0)."
    }

    /// „31.12.2026. 09:05”
    static func dateTime(_ date: Date) -> String {
        "\(self.date(date)) \(time(date))"
    }

    static func time(_ date: Date) -> String {
        let p = parts(date)
        return "\(two(p.hour)):\(two(p.minute))"
    }

    /// Kratko za spiskove: danas samo vreme, juče „juče”, inače datum
    static func short(_ date: Date) -> String {
        if calendar.isDateInToday(date) { return time(date) }
        if calendar.isDateInYesterday(date) { return "juče" }
        let p = parts(date)
        let year = parts(.now).year
        return p.year == year ? "\(p.day ?? 0).\(p.month ?? 0)." : self.date(date)
    }

    /// „2026-12-31”
    static func isoDay(_ date: Date) -> String {
        let p = parts(date)
        return "\(p.year ?? 0)-\(two(p.month))-\(two(p.day))"
    }

    /// „2026-12-31” → podne tog dana u Beogradu
    static func day(_ iso: String) -> Date? {
        let p = iso.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: p[0], month: p[1], day: p[2], hour: 12))
    }

    static func isoDayText(_ iso: String) -> String {
        day(iso).map(date) ?? iso
    }

    static func plural(_ count: Int, _ one: String, _ few: String, _ many: String) -> String {
        let n = abs(count)
        if n % 10 == 1, n % 100 != 11 { return one }
        if (2...4).contains(n % 10), !(12...14).contains(n % 100) { return few }
        return many
    }

    static func count(_ count: Int, _ one: String, _ few: String, _ many: String) -> String {
        "\(number(count)) \(plural(count, one, few, many))"
    }

    /// „pre 5 minuta” / „za 3 dana”
    static func relative(_ date: Date, now: Date = .now) -> String {
        let diff = date.timeIntervalSince(now)
        let seconds = abs(diff)
        let past = diff <= 0
        if seconds < 45 { return past ? "upravo sada" : "za manje od minut" }

        func amount() -> String {
            let minutes = Int((seconds / 60).rounded())
            if minutes < 60 { return "\(minutes) \(plural(minutes, "minut", "minuta", "minuta"))" }
            let hours = Int((seconds / 3600).rounded())
            if hours < 24 { return "\(hours) \(plural(hours, "sat", "sata", "sati"))" }
            let days = Int((seconds / 86_400).rounded())
            if days < 30 { return "\(days) \(plural(days, "dan", "dana", "dana"))" }
            let months = Int((Double(days) / 30.44).rounded())
            if months < 12 { return "\(months) \(plural(months, "mesec", "meseca", "meseci"))" }
            let years = Int((Double(days) / 365.25).rounded())
            return "\(years) \(plural(years, "godinu", "godine", "godina"))"
        }
        return past ? "pre \(amount())" : "za \(amount())"
    }

    static func number(_ value: Int) -> String {
        let digits = String(abs(value))
        var result = ""
        for (index, digit) in digits.enumerated() {
            if index > 0, (digits.count - index) % 3 == 0 { result.append(".") }
            result.append(digit)
        }
        return value < 0 ? "-\(result)" : result
    }

    static func money(_ value: Double, _ currency: String) -> String {
        let cents = Int((value * 100).rounded())
        let whole = number(cents / 100)
        let amount = cents % 100 == 0 ? whole : "\(whole),\(String(format: "%02d", cents % 100))"
        return "\(amount) \(currency == "EUR" ? "€" : "RSD")"
    }

    static func bytes(_ bytes: Int) -> String {
        if bytes < 1024 { return "\(bytes) B" }
        if bytes < 1024 * 1024 { return "\(Int((Double(bytes) / 1024).rounded())) KB" }
        return String(format: "%.1f MB", Double(bytes) / 1024 / 1024)
    }

    static func percent(_ part: Int, of total: Int) -> String {
        total > 0 ? "\(Int((Double(part) / Double(total) * 100).rounded()))%" : "0%"
    }

    // MARK: Telefon (lib/format.ts)

    private static func normalizedPhone(_ value: String) -> String? {
        if value.contains(where: { $0.isLetter || $0 == "," || $0 == ";" }) { return nil }
        let digits = value.filter { $0.isASCII && $0.isNumber }
        guard (6...15).contains(digits.count) else { return nil }
        if value.trimmed.hasPrefix("+") { return "+" + digits }
        if digits.hasPrefix("00") { return "+" + digits.dropFirst(2) }
        if digits.hasPrefix("0") { return "+381" + digits.dropFirst() }
        if digits.hasPrefix("381"), digits.count >= 11 { return "+" + digits }
        return digits
    }

    static func phone(_ value: String?) -> String? {
        guard let raw = value?.trimmed, !raw.isEmpty else { return nil }
        guard let phone = normalizedPhone(raw) else { return raw }
        let characters = Array(phone)
        guard phone.hasPrefix("+38"), characters.count > 4, characters[3] != "0" else {
            return phone.hasPrefix("+") ? raw : phone
        }
        let cuts = [0, 4, 6, 9, characters.count].map { min($0, characters.count) }
        return zip(cuts, cuts.dropFirst()).map { String(characters[$0..<$1]) }.filter { !$0.isEmpty }
            .joined(separator: " ")
    }

    static func phoneURL(_ value: String?) -> URL? {
        value.flatMap(normalizedPhone).flatMap { URL(string: "tel:\($0)") }
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
    /// nil za prazan tekst
    var filled: String? { trimmed.isEmpty ? nil : self }
}

extension Optional where Wrapped == String {
    var orDash: String { self?.filled ?? "—" }
}
