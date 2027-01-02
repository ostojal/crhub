import UIKit
import UserNotifications

/// Obaveštenja: dozvola, prijava telefona na serveru, otvaranje poruke i
/// dugmad „Odgovori” i „Pročitano”.
@MainActor
final class Push: NSObject, ObservableObject {
    static let shared = Push()

    enum Status: Equatable {
        case unknown, active, denied
        case failed(String)
    }

    @Published private(set) var status: Status = .unknown

    private static let category = "INBOX"
    private static let replyAction = "REPLY"
    private static let readAction = "READ"

    private let center = UNUserNotificationCenter.current()
    private var token: String?
    private var isRegistered = false
    private var isRegistering = false

    func start() {
        center.delegate = self
        // Sa zaključanog telefona niko ne sme da pošalje mejl u tvoje ime
        let reply = UNTextInputNotificationAction(
            identifier: Self.replyAction,
            title: "Odgovori",
            options: [.authenticationRequired],
            icon: UNNotificationActionIcon(systemImageName: "arrowshape.turn.up.left"),
            textInputButtonTitle: "Pošalji",
            textInputPlaceholder: "Napiši odgovor…"
        )
        let read = UNNotificationAction(
            identifier: Self.readAction,
            title: "Označi kao pročitano",
            options: [.authenticationRequired],
            icon: UNNotificationActionIcon(systemImageName: "envelope.open")
        )
        center.setNotificationCategories([
            UNNotificationCategory(
                identifier: Self.category,
                actions: [reply, read],
                intentIdentifiers: [],
                hiddenPreviewsBodyPlaceholder: "Novi odgovor"
            ),
        ])
    }

    /// Zove se kad je korisnik prijavljen i strana učitana. Dozvola se traži
    /// samo prvi put; posle se samo proverava.
    func activate() {
        guard !isRegistered else { return }
        if token != nil { return register() }
        Task {
            let granted = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            guard granted else {
                status = .denied
                return
            }
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    /// Dozvola može da se promeni u podešavanjima telefona.
    func recheck() {
        Task {
            let allowed = await center.notificationSettings().authorizationStatus == .authorized
            if !allowed {
                status = .denied
            } else if status == .denied {
                status = .unknown
                activate()
            }
        }
    }

    func received(token: String) {
        if token != self.token { isRegistered = false }
        self.token = token
        register()
    }

    func failed(_ message: String) {
        status = .failed(message)
    }

    /// Server telefon briše pri odjavi (disablePush)
    func signedOut() {
        isRegistered = false
        status = .unknown
    }

    private func register() {
        guard let token, !isRegistering, let page = TabsController.current?.readyPage else { return }
        isRegistering = true
        Task {
            defer { isRegistering = false }
            let result = await page.action("registerDevice", [token])
            switch result {
            case .success:
                isRegistered = true
                status = .active
            case .failure(let error):
                status = .failed(error.localizedDescription)
            }
        }
    }

    /// Pročitana poruka više ne treba da stoji među obaveštenjima. Bez broja
    /// se sklanjaju sve.
    func clear(inboxId: Int? = nil) {
        Task {
            let ids = await center.deliveredNotifications()
                .filter {
                    guard let id = $0.request.content.userInfo["inboxId"] as? Int else { return false }
                    return inboxId == nil || id == inboxId
                }
                .map(\.request.identifier)
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
    }

    private func perform(_ body: [String: String], inboxId: Int) async {
        let task = UIApplication.shared.beginBackgroundTask()
        defer { UIApplication.shared.endBackgroundTask(task) }
        do {
            let result = try await API.post("/api/ios/inbox/\(inboxId)", body)
            if let badge = result.badge { try? await center.setBadgeCount(badge) }
            TabsController.current?.refreshInbox()
        } catch {
            guard let text = body["text"] else { return }
            // Napisan odgovor ne sme tiho da propadne
            let content = UNMutableNotificationContent()
            content.title = "Odgovor nije poslat"
            content.body = "\(error.localizedDescription)\nTvoj tekst: \(text)"
            content.sound = .default
            content.userInfo = ["url": "/api/inbox/\(inboxId)/open"]
            try? await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
        }
    }
}

// Namerno bez async varijanti: one završetak javljaju sa pozadinske niti, na
// šta UIKit gasi aplikaciju
extension Push: @preconcurrency UNUserNotificationCenterDelegate {
    // Obaveštenje se prikazuje i dok je aplikacija otvorena
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        TabsController.current?.refreshInbox()
        completionHandler([.banner, .list, .sound, .badge])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let info = response.notification.request.content.userInfo
        let inboxId = info["inboxId"] as? Int

        switch (response.actionIdentifier, inboxId) {
        case (Self.replyAction, let id?):
            let text = (response as? UNTextInputNotificationResponse)?.userText ?? ""
            Task {
                await perform(["action": "reply", "text": text], inboxId: id)
                completionHandler()
            }
        case (Self.readAction, let id?):
            Task {
                await perform(["action": "read"], inboxId: id)
                completionHandler()
            }
        case (UNNotificationDefaultActionIdentifier, _):
            SceneDelegate.open(info["url"] as? String ?? "/inbox")
            completionHandler()
        default:
            completionHandler()
        }
    }
}
