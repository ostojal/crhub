import Foundation

enum AppConfig {
    /// Adresa aplikacije na Vercelu, iz Config/Info.plist.
    static let baseURL: URL = {
        #if DEBUG
        // Za probu sa lokalnim serverom
        if let value = ProcessInfo.processInfo.environment["CRHUB_URL"], let url = URL(string: value) {
            return url
        }
        #endif
        guard
            let value = Bundle.main.object(forInfoDictionaryKey: "CRHubURL") as? String,
            let url = URL(string: value)
        else { fatalError("CRHubURL u Config/Info.plist nije ispravan") }
        return url
    }()

    /// Po ovome sajt zna da zaglavlje i donju traku crta aplikacija (lib/ios/app.ts).
    static let userAgentMark = "CRHubiOS/1.0"

    static func url(_ path: String) -> URL {
        URL(string: path, relativeTo: baseURL)?.absoluteURL ?? baseURL
    }

    static func isOwn(_ url: URL) -> Bool {
        url.host() == baseURL.host() && url.port == baseURL.port && url.scheme == baseURL.scheme
    }
}
