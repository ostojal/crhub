import AuthenticationServices
import CryptoKit
import UIKit

/// Prijava. Google je ne dozvoljava unutar aplikacije, pa se radi u Safariju, a
/// ovde stiže kod koji se menja za kolačić sesije.
@MainActor
final class Session: NSObject {
    static let shared = Session()

    private static let signedInKey = "signedIn"
    private static let renewedKey = "sessionRenewedAt"

    private var authSession: ASWebAuthenticationSession?

    private(set) var isSignedIn: Bool {
        get { UserDefaults.standard.bool(forKey: Self.signedInKey) }
        set { UserDefaults.standard.set(newValue, forKey: Self.signedInKey) }
    }

    /// Zove se jednom, pri pokretanju.
    func start() {
        #if DEBUG
        // Proba sa lokalnim serverom, bez Google prijave
        if let value = ProcessInfo.processInfo.environment["CRHUB_SESSION"],
           let host = AppConfig.baseURL.host(),
           let cookie = HTTPCookie(properties: [
               .name: "authjs.session-token", .value: value, .domain: host, .path: "/",
               .expires: Date().addingTimeInterval(86_400),
           ]) {
            HTTPCookieStorage.shared.setCookie(cookie)
            isSignedIn = true
        }
        #endif
    }

    func signIn() async throws {
        let verifier = Self.base64URL(Data((0..<32).map { _ in UInt8.random(in: .min ... .max) }))
        let challenge = Self.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))

        let callback = try await openInSafari(AppConfig.url("/api/ios/login?challenge=\(challenge)"))
        guard let code = Self.parameter("code", in: callback) else {
            throw Failure(message: "Prijava nije uspela. Pokušaj ponovo.")
        }
        try await API.post("/api/ios/session", ["code": code, "verifier": verifier])
        isSignedIn = true
    }

    func signedOut() {
        isSignedIn = false
        for cookie in HTTPCookieStorage.shared.cookies(for: AppConfig.baseURL) ?? [] {
            HTTPCookieStorage.shared.deleteCookie(cookie)
        }
    }

    /// Sesija ističe posle 30 dana od poslednjeg produženja, a podaci za ekrane
    /// je ne produžavaju. Jednom dnevno je produži ova adresa.
    func renew() async {
        let last = UserDefaults.standard.object(forKey: Self.renewedKey) as? Date ?? .distantPast
        guard Date.now.timeIntervalSince(last) > 86_400 else { return }
        if (try? await API.get("/api/auth/session")) != nil {
            UserDefaults.standard.set(Date.now, forKey: Self.renewedKey)
        }
    }

    enum Gmail: String { case personal = "", campaigns = "kampanje" }

    /// Povezivanje Gmail naloga. Vraća ishod koji javlja server („connected”…),
    /// ili nil kad je prozor zatvoren.
    func connectGmail(_ kind: Gmail) async throws -> String? {
        let query = kind == .personal ? "" : "?za=\(kind.rawValue)"
        do {
            let callback = try await openInSafari(AppConfig.url("/api/ios/google\(query)"))
            return Self.parameter("gmail", in: callback)
        } catch ASWebAuthenticationSessionError.canceledLogin {
            return nil
        }
    }

    private static func parameter(_ name: String, in url: URL) -> String? {
        URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == name }?.value
    }

    /// Strana u Safarijevom prozoru koji deli prijavu sa Safarijem. Vraća
    /// adresu kojom se vratila u aplikaciju.
    private func openInSafari(_ url: URL) async throws -> URL {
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
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor(windowScene: scenes[0])
    }
}
