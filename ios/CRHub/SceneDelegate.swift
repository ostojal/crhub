import Combine
import SwiftUI
import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    private(set) static weak var current: SceneDelegate?

    var window: UIWindow?

    private var theme: AnyCancellable?
    /// Putanja iz obaveštenja koje je otvorilo aplikaciju; može da stigne i
    /// pre nego što prozor postoji
    private static var pendingPath: String?

    private var tabs: TabsController? { window?.rootViewController as? TabsController }

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let scene = scene as? UIWindowScene else { return }
        Self.current = self

        let window = UIWindow(windowScene: scene)
        window.backgroundColor = UIColor(named: "Background")
        window.rootViewController = UIViewController()
        self.window = window
        window.makeKeyAndVisible()

        // Tema izabrana u aplikaciji važi i za trake
        theme = Shell.shared.$state.map { $0?.theme }.removeDuplicates().sink { [weak window] theme in
            window?.overrideUserInterfaceStyle =
                switch theme {
                case "dark": .dark
                case "light": .light
                default: .unspecified
                }
        }

        Task {
            await Session.shared.start()
            showRoot()
        }
    }

    /// Otvara putanju sa sajta; radi i dok se aplikacija tek pokreće.
    static func open(_ path: String) {
        if let tabs = current?.tabs { tabs.open(path) } else { pendingPath = path }
    }

    func signedOut() {
        guard tabs != nil else { return }
        Session.shared.signedOut()
        Shell.shared.reset()
        Push.shared.signedOut()
        showRoot()
    }

    private func showRoot() {
        guard let window else { return }
        let root: UIViewController
        if Session.shared.isSignedIn {
            root = TabsController(initialPath: Self.pendingPath)
            Self.pendingPath = nil
        } else {
            root = UIHostingController(rootView: LoginView { [weak self] in self?.showRoot() })
        }
        window.rootViewController?.dismiss(animated: false)
        window.rootViewController = root
        UIView.transition(with: window, duration: 0.25, options: .transitionCrossDissolve) {}
    }
}
