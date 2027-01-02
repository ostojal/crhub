import Combine
import UIKit
import UserNotifications

struct NavLink: Codable, Hashable {
    let href: String
    let label: String
    let description: String
    let icon: String
    var group: String?
    var bottom: Bool?

    var symbol: String {
        switch icon {
        case "home": "house"
        case "contacts": "person.2"
        case "companies": "building.2"
        case "emails": "envelope"
        case "campaigns": "megaphone"
        case "inbox": "tray"
        case "tasks": "checklist"
        case "analytics": "chart.bar"
        case "accounts": "at"
        case "users": "person.badge.key"
        case "templates": "doc.text"
        case "projects": "folder"
        case "categories": "tag"
        case "tags": "sparkles"
        case "history": "clock.arrow.circlepath"
        case "trash": "trash"
        default: "doc"
        }
    }
}

/// Ko je prijavljen, na kom je projektu i koje strane vidi. Šalje ga sajt
/// (components/ios/ios-bridge.tsx), a pamti se da bi se pri sledećem otvaranju
/// trake iscrtale odmah.
struct ShellState: Codable, Equatable {
    struct User: Codable, Equatable {
        let name: String
        let email: String
        let image: String?
        let role: String
    }

    struct Project: Codable, Equatable {
        let slug: String
        let name: String
    }

    let theme: String
    let user: User
    let projects: [Project]
    let activeProject: String?
    let links: [NavLink]

    var projectName: String {
        projects.first { $0.slug == activeProject }?.name ?? "CR HUB"
    }
}

struct NotificationsState: Codable {
    struct Item: Codable, Identifiable {
        let id: Int
        let kind: String
        let title: String
        let body: String?
        let href: String?
        let read: Bool
        let createdAt: String
    }

    struct Alert: Codable {
        let title: String
        let body: String
    }

    let unread: Int
    let inboxUnread: Int
    let badge: Int?
    let items: [Item]
    let alerts: [Alert]
}

@MainActor
final class Shell: ObservableObject {
    static let shared = Shell()

    private static let key = "shell"

    @Published private(set) var state: ShellState?
    @Published private(set) var notifications: NotificationsState?
    @Published private(set) var avatar: UIImage?

    private var avatarURL: String?

    private init() {
        if let data = UserDefaults.standard.data(forKey: Self.key) {
            state = try? JSONDecoder().decode(ShellState.self, from: data)
        }
        loadAvatar()
    }

    /// Strane na donjoj traci. Dok se ne zna uloga važe one koje vidi većina.
    var tabs: [NavLink] {
        let links = state?.links.filter { $0.bottom == true } ?? []
        if !links.isEmpty { return links }
        return [
            NavLink(href: "/inbox", label: "Inbox", description: "", icon: "inbox", bottom: true),
            NavLink(href: "/zadaci", label: "Zadaci", description: "", icon: "tasks", bottom: true),
        ]
    }

    func update(_ new: ShellState) {
        guard new != state else { return }
        state = new
        UserDefaults.standard.set(try? JSONEncoder().encode(new), forKey: Self.key)
        loadAvatar()
    }

    func update(_ new: NotificationsState) {
        notifications = new
        guard let badge = new.badge else { return }
        UNUserNotificationCenter.current().setBadgeCount(badge)
        if badge == 0 { Push.shared.clear() }
    }

    func reset() {
        state = nil
        notifications = nil
        avatar = nil
        avatarURL = nil
        UserDefaults.standard.removeObject(forKey: Self.key)
        let center = UNUserNotificationCenter.current()
        center.setBadgeCount(0)
        center.removeAllDeliveredNotifications()
    }

    private func loadAvatar() {
        guard let image = state?.user.image, image != avatarURL, let url = URL(string: image) else { return }
        avatarURL = image
        Task {
            guard
                let (data, _) = try? await URLSession.shared.data(from: url),
                let picture = UIImage(data: data),
                avatarURL == image
            else { return }
            let size = CGSize(width: 30, height: 30)
            avatar = UIGraphicsImageRenderer(size: size).image { _ in
                let frame = CGRect(origin: .zero, size: size)
                UIBezierPath(ovalIn: frame).addClip()
                picture.draw(in: frame)
            }.withRenderingMode(.alwaysOriginal)
        }
    }
}
