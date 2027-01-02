import SwiftUI
import UIKit

/// Kratka poruka o ishodu. Stoji u svom prozoru, da se vidi i preko otvorenih
/// prozora i tastature.
@MainActor
@Observable
final class Toast {
    enum Kind { case success, error }

    struct Message: Equatable {
        let id = UUID()
        let text: String
        let kind: Kind
    }

    static let shared = Toast()

    private(set) var current: Message?

    @ObservationIgnored private var window: UIWindow?
    @ObservationIgnored private var hiding: Task<Void, Never>?

    static func show(_ text: String, _ kind: Kind = .success) {
        shared.show(Message(text: text, kind: kind))
    }

    private func show(_ message: Message) {
        attach()
        UINotificationFeedbackGenerator().notificationOccurred(message.kind == .success ? .success : .error)
        UIAccessibility.post(notification: .announcement, argument: message.text)
        withAnimation(.bouncy(duration: 0.35)) { current = message }

        hiding?.cancel()
        hiding = Task {
            // Duža poruka stoji duže, da stigne da se pročita
            try? await Task.sleep(for: .seconds(message.kind == .success ? 2.2 : 3 + Double(message.text.count) / 30))
            guard !Task.isCancelled else { return }
            withAnimation(.snappy) { current = nil }
        }
    }

    private func attach() {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard window == nil, let scene = scenes.first else { return }
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .alert + 1
        window.backgroundColor = .clear
        window.isUserInteractionEnabled = false
        window.overrideUserInterfaceStyle = AppModel.shared.theme.style
        let host = UIHostingController(rootView: ToastView())
        host.view.backgroundColor = .clear
        window.rootViewController = host
        window.isHidden = false
        self.window = window
    }
}

private struct ToastView: View {
    var body: some View {
        VStack {
            if let message = Toast.shared.current {
                HStack(spacing: 10) {
                    Image(systemName: message.kind == .success ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                        .foregroundStyle(message.kind == .success ? Tint.emerald.text : .danger)
                    Text(message.text).font(.subheadline.weight(.medium)).lineLimit(5)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .glassEffect(.regular, in: .rect(cornerRadius: 24))
                .padding(.horizontal, 20)
                .padding(.top, 6)
                .transition(.move(edge: .top).combined(with: .opacity))
                .id(message.id)
            }
            Spacer()
        }
        .frame(maxWidth: .infinity)
    }
}
