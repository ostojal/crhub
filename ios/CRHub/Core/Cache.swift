import CryptoKit
import Foundation

/// Poslednji podaci svakog ekrana. Ekran se iz keša iscrta odmah, a sveži
/// podaci stignu za njim, pa se pri otvaranju ne gleda u prazno.
@MainActor
enum Cache {
    private static var memory: [String: Any] = [:]
    private static let queue = DispatchQueue(label: "cache", qos: .utility)

    nonisolated private static let folder: URL = {
        let url = URL.cachesDirectory.appending(path: "ekrani", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }()

    nonisolated private static func file(_ key: String) -> URL {
        let hash = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        return folder.appending(path: hash)
    }

    static func inMemory<T>(_ key: String) -> T? {
        memory[key] as? T
    }

    static func read<T: Decodable>(_ type: T.Type, _ key: String) async -> T? {
        if let value = memory[key] as? T { return value }
        let value = await readFile(type, key)
        if let value, memory[key] == nil { memory[key] = value }
        return value
    }

    nonisolated private static func readFile<T: Decodable>(_ type: T.Type, _ key: String) async -> T? {
        guard let data = try? Data(contentsOf: file(key)) else { return nil }
        return try? API.decoder.decode(type, from: data)
    }

    static func write(_ key: String, _ value: Any, _ data: Data) {
        memory[key] = value
        queue.async {
            // Podaci o kontaktima: nečitljivi dok je telefon zaključan
            try? data.write(to: file(key), options: [.atomic, .completeFileProtection])
        }
    }

    static func clear() {
        memory = [:]
        queue.async {
            let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
            files.forEach { try? FileManager.default.removeItem(at: $0) }
        }
    }
}
