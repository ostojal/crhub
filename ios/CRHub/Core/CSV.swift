import Foundation

/// Čitanje CSV fajla. Isto što i lib/read-csv-file.ts i lib/campaigns/csv.ts:
/// Excel na srpskom Windows-u snima kao Windows-1250, a razdvaja tačka-zarezom.
enum CSV {
    nonisolated static func text(_ data: Data) -> String {
        if data.starts(with: [0xFF, 0xFE]) || data.starts(with: [0xFE, 0xFF]) {
            return String(data: data, encoding: .utf16) ?? ""
        }
        return String(data: data, encoding: .utf8)
            ?? String(data: data, encoding: .windowsCP1250)
            ?? String(decoding: data, as: UTF8.self)
    }

    nonisolated static func parse(_ text: String) -> [[String]] {
        let scalars = Array(text.unicodeScalars.drop { $0 == "\u{FEFF}" })
        let separator = delimiter(scalars)
        var rows: [[String]] = []
        var row: [String] = []
        var cell = String.UnicodeScalarView()
        var isQuoted = false
        var index = 0

        func endRow() {
            row.append(String(cell))
            cell = .init()
            if row.contains(where: { !$0.trimmed.isEmpty }) { rows.append(row.map(\.trimmed)) }
            row = []
        }

        while index < scalars.count {
            let scalar = scalars[index]
            if isQuoted {
                if scalar == "\"" {
                    if index + 1 < scalars.count, scalars[index + 1] == "\"" {
                        cell.append("\"")
                        index += 1
                    } else {
                        isQuoted = false
                    }
                } else {
                    cell.append(scalar)
                }
            } else if scalar == "\"", cell.isEmpty {
                isQuoted = true
            } else if scalar == separator {
                row.append(String(cell))
                cell = .init()
            } else if scalar == "\n" || scalar == "\r" {
                if scalar == "\r", index + 1 < scalars.count, scalars[index + 1] == "\n" { index += 1 }
                endRow()
            } else {
                cell.append(scalar)
            }
            index += 1
        }
        endRow()
        return rows
    }

    /// Znak koji se u prvom redu pojavljuje najčešće, van navodnika
    private static func delimiter(_ scalars: [Unicode.Scalar]) -> Unicode.Scalar {
        var counts: [Unicode.Scalar: Int] = [",": 0, ";": 0, "\t": 0]
        var isQuoted = false
        for scalar in scalars {
            if scalar == "\"" { isQuoted.toggle() }
            if !isQuoted, scalar == "\n" || scalar == "\r" { break }
            if !isQuoted, let count = counts[scalar] { counts[scalar] = count + 1 }
        }
        return [";", "\t", ","].max { counts[$0]! < counts[$1]! } ?? ","
    }
}
