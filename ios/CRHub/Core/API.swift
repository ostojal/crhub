import Foundation
import os

/// Greška sa porukom koja može da se prikaže.
struct Failure: LocalizedError {
    let message: String
    /// Ceo odgovor servera, kad uz poruku stiže još nešto (npr. da je adresa blokirana)
    var data: Data?

    var errorDescription: String? { message }
}

/// Dva zahteva na kojima počiva cela aplikacija: podaci za ekran i radnja.
/// Radnje su iste server akcije koje pozivaju dugmad na sajtu.
enum API {
    private struct ErrorBody: Decodable {
        let error: String?
        let pending: String?
    }

    private struct Outcome: Decodable {
        let ok: Bool?
        let error: String?
    }

    static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            guard let date = ISODate.parse(text) else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: text))
            }
            return date
        }
        return decoder
    }()

    /// Van glavne niti, da veliki spisak ne zaustavi listanje
    nonisolated static func decode<T: Decodable>(_ type: T.Type, from data: Data) async throws -> T {
        do {
            return try decoder.decode(type, from: data)
        } catch {
            #if DEBUG
            print("[API] \(type): \(error)")
            #endif
            throw Failure(message: "Podaci sa servera nisu u očekivanom obliku. Osveži aplikaciju.")
        }
    }

    static func screen(_ name: String, _ query: [String: String]) async throws -> Data {
        var components = URLComponents(url: AppConfig.url("/api/ios/screen/\(name)"), resolvingAgainstBaseURL: true)!
        if !query.isEmpty {
            components.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
            // URLComponents ostavlja „+”, a server ga čita kao razmak
            components.percentEncodedQuery = components.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        return try await send(URLRequest(url: components.url!))
    }

    static func call(_ name: String, _ args: [Any?]) async throws -> Data {
        let data = try await post("/api/ios/action", ["name": name, "args": args.map { $0 ?? NSNull() }])
        if let outcome = try? decoder.decode(Outcome.self, from: data), outcome.ok == false {
            throw Failure(message: outcome.error ?? "Radnja nije uspela.", data: data)
        }
        return data
    }

    static func call<T: Decodable>(_ type: T.Type, _ name: String, _ args: Any?...) async throws -> T {
        try await decode(type, from: call(name, args))
    }

    static func get(_ path: String) async throws -> Data {
        try await send(URLRequest(url: AppConfig.url(path)))
    }

    @discardableResult
    static func post(_ path: String, _ body: [String: Any]) async throws -> Data {
        var request = URLRequest(url: AppConfig.url(path))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        return try await send(request)
    }

    private static func send(_ request: URLRequest) async throws -> Data {
        var request = request
        request.timeoutInterval = 60
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue(AppConfig.userAgent, forHTTPHeaderField: "User-Agent")

        let t0 = Date.now, what = request.url!.path() // PROBA
        let log = Logger(subsystem: "com.ostojal.crhub", category: "proba") // PROBA
        log.error("PROBA -> \(what, privacy: .public)") // PROBA
        defer { log.error("PROBA <- \(what, privacy: .public) \(Int(Date.now.timeIntervalSince(t0) * 1000)) ms") } // PROBA
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch let error as URLError {
            switch error.code {
            case .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed:
                throw Failure(message: "Nema interneta. Proveri vezu i pokušaj ponovo.")
            default:
                throw Failure(message: "Server trenutno ne odgovara. Pokušaj ponovo.")
            }
        }

        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status != 200 else { return data }

        let body = try? decoder.decode(ErrorBody.self, from: data)
        if let email = body?.pending {
            await AppModel.shared.becamePending(email)
        } else if status == 401, request.url?.path() != "/api/ios/session" {
            await AppModel.shared.signedOut()
        }
        throw Failure(message: body?.error ?? "Server trenutno ne odgovara. Pokušaj ponovo.")
    }
}

/// Objekat za server akciju; prazne vrednosti idu kao null.
func object(_ fields: [String: Any?]) -> [String: Any] {
    fields.mapValues { $0 ?? NSNull() }
}
