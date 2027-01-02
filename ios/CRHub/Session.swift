import AuthenticationServices
import CryptoKit
import WebKit

/// Prijava i kolačić sesije. Google ne dozvoljava prijavu unutar aplikacije, pa
/// se ona radi u Safariju, a ovde stiže kod koji se menja za sesiju.
@MainActor
final class Session: NSObject {
    static let shared = Session()

    private static let key = "signedIn"

    struct Failure: LocalizedError {
        let errorDescription: String?
    }

    private var authSession: ASWebAuthenticationSession?

    private var cookieStore: WKHTTPCookieStore { WKWebsiteDataStore.default().httpCookieStore }

    private(set) var isSignedIn: Bool {
        get { UserDefaults.standard.bool(forKey: Self.key) }
        set { UserDefaults.standard.set(newValue, forKey: Self.key) }
    }

    /// Zove se jednom, pri pokretanju.
    func start() async {
        cookieStore.add(self)
        #if DEBUG
        // Proba sa lokalnim serverom, bez Google prijave
        if let value = ProcessInfo.processInfo.environment["CRHUB_SESSION"],
           let host = AppConfig.baseURL.host(),
           let cookie = HTTPCookie(properties: [
               .name: "authjs.session-token", .value: value, .domain: host, .path: "/",
               .expires: Date().addingTimeInterval(86_400),
           ]) {
            await cookieStore.setCookie(cookie)
            isSignedIn = true
        }
        #endif
    }

    func signIn() async throws {
        let verifier = Self.base64URL(Data((0..<32).map { _ in UInt8.random(in: .min ... .max) }))
        let challenge = Self.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))

        let callback = try await openInSafari(AppConfig.url("/api/ios/login?challenge=\(challenge)"))
        guard
            let code = URLComponents(url: callback, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "code" })?.value
        else { throw Failure(errorDescription: "Prijava nije uspela. Pokušaj ponovo.") }

        try await API.post("/api/ios/session", ["code": code, "verifier": verifier])
        // Sesija je stigla u kolačiću; isti mora da ima i prikaz strana
        for cookie in HTTPCookieStorage.shared.cookies(for: AppConfig.baseURL) ?? [] {
            await cookieStore.setCookie(cookie)
        }
        isSignedIn = true
    }

    func signedOut() {
        isSignedIn = false
    }

    /// Strana u Safarijevom prozoru koji deli prijavu sa Safarijem. Vraća
    /// adresu kojom se vratila u aplikaciju.
    @discardableResult
    func openInSafari(_ url: URL) async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(url: url, callback: .customScheme("crhub")) { callback, error in
                if let callback {
                    continuation.resume(returning: callback)
                } else {
                    continuation.resume(throwing: error ?? CancellationError())
                }
            }
            session.presentationContextProvider = self
            authSession = session
            session.start()
        }
    }

    private static func base64URL(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}

extension Session: ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        // Prijava se pokreće dodirom, pa prozor uvek postoji
        SceneDelegate.current!.window!
    }
}

/// Dugmad na obaveštenju rade dok je aplikacija u pozadini, bez otvorene
/// strane, pa im treba isti kolačić sesije koji ima i prikaz strana.
extension Session: WKHTTPCookieStoreObserver {
    func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
        cookieStore.getAllCookies { cookies in
            let storage = HTTPCookieStorage.shared
            let current = cookies.filter { $0.domain == AppConfig.baseURL.host() }
            for old in storage.cookies(for: AppConfig.baseURL) ?? []
            where !current.contains(where: { $0.name == old.name }) {
                storage.deleteCookie(old)
            }
            current.forEach(storage.setCookie)
        }
    }
}

enum API {
    private struct ErrorBody: Decodable { let error: String }
    struct Result: Decodable {
        var message: String?
        var badge: Int?
    }

    @discardableResult
    static func post(_ path: String, _ body: [String: String]) async throws -> Result {
        var request = URLRequest(url: AppConfig.url(path))
        request.httpMethod = "POST"
        request.timeoutInterval = 60
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(AppConfig.userAgentMark, forHTTPHeaderField: "User-Agent")
        request.httpBody = try JSONEncoder().encode(body)

        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            let text = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.error
            throw Session.Failure(errorDescription: text ?? "Server trenutno ne odgovara. Pokušaj ponovo.")
        }
        return try JSONDecoder().decode(Result.self, from: data)
    }
}
