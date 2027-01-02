import Combine
import SafariServices
import SwiftUI
import UIKit
import WebKit

/// Jedna strana sajta između izvornih traka. Svaka stavka donje trake ima
/// svoju i ona ostaje učitana, pa je prelazak između njih trenutan.
final class WebViewController: UIViewController {
    private(set) var isReady = false

    var onReady: (() -> Void)?

    private let rootPath: String
    private var pendingPath: String?
    private var hasStarted = false
    private var needsReload = false
    private var observers: [Any] = []
    private var downloads: [WKDownload: URL] = [:]

    /// Ono od čega su dugmad u traci napravljena
    private struct BarContent: Equatable {
        let shell: ShellState?
        let avatar: UIImage?
    }

    private var bar: BarContent?
    private weak var bell: UIBarButtonItem?

    private let refreshControl = UIRefreshControl()
    private let spinner = UIActivityIndicatorView(style: .large)

    private lazy var webView: WKWebView = {
        let configuration = WKWebViewConfiguration()
        configuration.applicationNameForUserAgent = AppConfig.userAgentMark
        configuration.allowsInlineMediaPlayback = true
        configuration.userContentController.add(WeakHandler(self), name: "crhub")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = true
        view.allowsLinkPreview = false
        // Bez belog bljeska pre prvog iscrtavanja u tamnoj temi
        view.isOpaque = false
        view.backgroundColor = UIColor(named: "Background")
        view.underPageBackgroundColor = UIColor(named: "Background")
        #if DEBUG
        view.isInspectable = true
        #endif
        return view
    }()

    init(path: String) {
        rootPath = path
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    // MARK: Prikaz

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Background")

        for subview in [webView, spinner] {
            subview.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(subview)
        }
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])

        // Trake po ovome znaju kad da se skupe i gde da zamute sadržaj
        setContentScrollView(webView.scrollView)
        refreshControl.addAction(UIAction { [weak self] _ in self?.pullToRefresh() }, for: .valueChanged)
        webView.scrollView.refreshControl = refreshControl

        observers = [
            webView.observe(\.canGoBack) { [weak self] _, _ in
                MainActor.assumeIsolated { self?.updateBackButton() }
            },
            webView.observe(\.url) { [weak self] _, _ in
                MainActor.assumeIsolated { self?.urlChanged() }
            },
            Shell.shared.$state.receive(on: DispatchQueue.main).sink { [weak self] _ in self?.updateBar() },
            Shell.shared.$notifications.receive(on: DispatchQueue.main).sink { [weak self] _ in self?.updateBar() },
            Shell.shared.$avatar.receive(on: DispatchQueue.main).sink { [weak self] _ in self?.updateBar() },
        ]
        start()
    }

    /// Koliko strane prekrivaju trake. Bez ovoga se pri povratku na prethodnu
    /// stranu njen vrh sakrije iza gornje trake.
    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        webView.obscuredContentInsets = view.safeAreaInsets
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        if needsReload { reload() }
    }

    /// Učitava stranu; zove se i unapred, dok je stavka još u pozadini.
    func start() {
        guard !hasStarted else { return }
        hasStarted = true
        loadViewIfNeeded()
        load(pendingPath ?? rootPath)
        pendingPath = nil
    }

    private func load(_ path: String) {
        isReady = false
        contentUnavailableConfiguration = nil
        if webView.url == nil { spinner.startAnimating() }
        webView.load(URLRequest(url: AppConfig.url(path), timeoutInterval: 30))
    }

    private func reload() {
        needsReload = false
        isReady = false
        contentUnavailableConfiguration = nil
        if webView.url == nil { load(rootPath) } else { webView.reload() }
    }

    /// Otvara putanju u ovoj stavci. Kad je strana već učitana prelazi se bez
    /// ponovnog učitavanja; adrese pod /api/ samo preusmeravaju, pa ne mogu tako.
    func open(_ path: String) {
        guard hasStarted else {
            pendingPath = path
            return
        }
        if isReady, !path.hasPrefix("/api/") {
            Task { _ = try? await call("navigate", [path]) }
        } else {
            load(path)
        }
    }

    /// Prva strana u praznoj, unapred učitanoj stavci (rezultat pretrage).
    /// Zamenjuje postojeću, pa „nazad” ne vodi na nju.
    func openFirst(_ path: String) {
        guard hasStarted, isReady else {
            pendingPath = path
            if hasStarted { load(path) }
            return
        }
        webView.alpha = 0
        spinner.startAnimating()
        Task {
            _ = try? await call("replace", [path])
            // Dok se nova strana ne iscrta ne vidi se ona koja je zamenjena
            for _ in 0..<100 where webView.url?.path() != AppConfig.url(path).path() {
                try? await Task.sleep(for: .milliseconds(50))
            }
            spinner.stopAnimating()
            UIView.animate(withDuration: 0.15) { self.webView.alpha = 1 }
        }
    }

    /// Dodir na već izabranu stavku: prvo na vrh, pa na početnu stranu stavke.
    func reselected() {
        let scroll = webView.scrollView
        let top = -scroll.adjustedContentInset.top
        if scroll.contentOffset.y > top + 1 {
            scroll.setContentOffset(CGPoint(x: 0, y: top), animated: true)
        } else if webView.url?.path() != rootPath || webView.url?.query() != nil {
            open(rootPath)
        }
    }

    func refresh() {
        guard isReady else { return }
        Task { _ = try? await call("refresh") }
    }

    private func pullToRefresh() {
        Task {
            if isReady { _ = try? await call("refresh") } else { reload() }
            try? await Task.sleep(for: .milliseconds(400))
            refreshControl.endRefreshing()
        }
    }

    // MARK: Traka na vrhu

    private func updateBar() {
        let shell = Shell.shared
        defer {
            let count = (shell.notifications?.unread ?? 0) + (shell.notifications?.alerts.count ?? 0)
            bell?.badge = count > 0 ? .count(count) : nil
        }
        // Nova dugmad zatvaraju otvoren meni, a brojači stižu i sami od sebe
        let content = BarContent(shell: shell.state, avatar: shell.avatar)
        guard content != bar else { return }
        bar = content

        navigationItem.title = shell.state?.projectName ?? "CR HUB"
        navigationItem.style = .navigator

        if let state = shell.state, state.projects.count > 1 {
            navigationItem.titleMenuProvider = { [weak self] _ in
                UIMenu(title: "Projekat", options: .singleSelection, children: state.projects.map { project in
                    UIAction(
                        title: project.name,
                        state: project.slug == state.activeProject ? .on : .off
                    ) { _ in self?.run("setProject", [project.slug]) }
                })
            }
        } else {
            navigationItem.titleMenuProvider = nil
        }

        guard let state = shell.state else {
            navigationItem.rightBarButtonItems = nil
            return
        }

        let bell = UIBarButtonItem(
            title: "Obaveštenja",
            image: UIImage(systemName: "bell"),
            primaryAction: UIAction(title: "Obaveštenja", image: UIImage(systemName: "bell")) { [weak self] _ in
                self?.showNotifications()
            }
        )
        self.bell = bell

        let account = UIBarButtonItem(
            title: "Nalog",
            image: shell.avatar ?? UIImage(systemName: "person.crop.circle"),
            menu: accountMenu(state)
        )
        navigationItem.rightBarButtonItems = [account, bell]
    }

    private func accountMenu(_ state: ShellState) -> UIMenu {
        let themes = [("system", "Kao na telefonu"), ("light", "Svetla"), ("dark", "Tamna")]
        return UIMenu(title: "\(state.user.name)\n\(state.user.role)", children: [
            UIMenu(
                title: "Tema",
                image: UIImage(systemName: "circle.lefthalf.filled"),
                options: .singleSelection,
                children: themes.map { value, title in
                    UIAction(title: title, state: value == state.theme ? .on : .off) { [weak self] _ in
                        self?.run("setTheme", [value])
                    }
                }
            ),
            UIAction(title: "Obaveštenja", image: UIImage(systemName: "bell.badge")) { [weak self] _ in
                self?.showNotifications()
            },
            UIMenu(options: .displayInline, children: [
                UIAction(
                    title: "Odjavi se",
                    image: UIImage(systemName: "rectangle.portrait.and.arrow.right"),
                    attributes: .destructive
                ) { [weak self] _ in self?.signOut() },
            ]),
        ])
    }

    private func updateBackButton() {
        // Na prvoj strani gest vraća na prethodni ekran, a dalje kroz istoriju
        navigationController?.interactivePopGestureRecognizer?.isEnabled = !webView.canGoBack
        guard webView.canGoBack else {
            navigationItem.leftBarButtonItem = nil
            return
        }
        guard navigationItem.leftBarButtonItem == nil else { return }
        navigationItem.leftBarButtonItem = UIBarButtonItem(
            title: "Nazad",
            image: UIImage(systemName: "chevron.backward"),
            primaryAction: UIAction(title: "Nazad", image: UIImage(systemName: "chevron.backward")) { [weak self] _ in
                self?.webView.goBack()
            }
        )
    }

    private func showNotifications() {
        let list = NotificationsView(
            page: self,
            open: { item in
                TabsController.current?.dismiss(animated: true)
                if let href = item.href { TabsController.current?.open(href) }
            }
        )
        let sheet = UIHostingController(rootView: list)
        sheet.sheetPresentationController?.detents = [.medium(), .large()]
        sheet.sheetPresentationController?.prefersGrabberVisible = true
        present(sheet, animated: true)
    }

    private func signOut() {
        Task {
            do {
                _ = try await call("signOut")
            } catch {
                // Uspešna odjava se završava prelaskom na /login, što ovde
                // izgleda kao prekid; greška je samo ako do njega ne dođe
                try? await Task.sleep(for: .seconds(3))
                guard Session.shared.isSignedIn else { return }
                showError("Odjava nije uspela. Proveri vezu i pokušaj ponovo.")
            }
        }
    }

    private func urlChanged() {
        guard let url = webView.url, AppConfig.isOwn(url) else { return }
        if url.path() == "/login" {
            SceneDelegate.current?.signedOut()
            return
        }
        if url.path() == "/inbox",
           let value = URLComponents(url: url, resolvingAgainstBaseURL: false)?
               .queryItems?.first(where: { $0.name == "m" })?.value,
           let id = Int(value) {
            Push.shared.clear(inboxId: id)
        }
    }

    // MARK: Veza sa stranom

    struct ActionFailure: LocalizedError {
        let errorDescription: String?
    }

    /// Zove metodu koju strana nudi (components/ios/ios-bridge.tsx).
    @discardableResult
    func call(_ method: String, _ arguments: [Any] = []) async throws -> Any? {
        try await withCheckedThrowingContinuation { continuation in
            webView.callAsyncJavaScript(
                """
                if (!window.crhubApp) throw new Error("Strana se još učitava.");
                return (await window.crhubApp[method](...args)) ?? null;
                """,
                arguments: ["method": method, "args": arguments],
                in: nil,
                in: .page
            ) { continuation.resume(with: $0.map { $0 as Any? }) }
        }
    }

    /// Izmena koja vraća { ok, message | error }, kao sve akcije na sajtu.
    func action(_ method: String, _ arguments: [Any] = []) async -> Result<String?, Error> {
        do {
            guard let result = try await call(method, arguments) as? [String: Any] else {
                return .success(nil)
            }
            if result["ok"] as? Bool == true { return .success(result["message"] as? String) }
            return .failure(ActionFailure(errorDescription: result["error"] as? String))
        } catch {
            return .failure(ActionFailure(errorDescription: "Izmena nije uspela. Proveri vezu i pokušaj ponovo."))
        }
    }

    private func run(_ method: String, _ arguments: [Any]) {
        Task {
            if case .failure(let error) = await action(method, arguments) {
                showError(error.localizedDescription)
            }
        }
    }

    private func showError(_ message: String) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "U redu", style: .default))
        present(alert, animated: true)
    }

    fileprivate func receive(_ message: WKScriptMessage) {
        // Mejlovi se prikazuju u okvirima unutar strane; sluša se samo sama strana
        guard
            message.frameInfo.isMainFrame,
            let url = message.frameInfo.request.url, AppConfig.isOwn(url),
            let body = message.body as? [String: Any],
            let type = body["type"] as? String,
            let data = try? JSONSerialization.data(withJSONObject: body)
        else { return }

        switch type {
        case "shell":
            guard let state = try? JSONDecoder().decode(ShellState.self, from: data) else { return }
            let previous = Shell.shared.state?.activeProject
            Shell.shared.update(state)
            if let previous, previous != state.activeProject {
                TabsController.current?.projectChanged(from: self)
            }
        case "notifications":
            guard let state = try? JSONDecoder().decode(NotificationsState.self, from: data) else { return }
            Shell.shared.update(state)
        case "ready":
            isReady = true
            spinner.stopAnimating()
            onReady?()
            onReady = nil
            Push.shared.activate()
        default:
            break
        }
    }

    private func openExternally(_ url: URL) {
        guard let scheme = url.scheme, ["http", "https"].contains(scheme) else {
            UIApplication.shared.open(url)
            return
        }
        // Gmail, LinkedIn i slično u svojoj aplikaciji ako je instalirana
        UIApplication.shared.open(url, options: [.universalLinksOnly: true]) { [weak self] opened in
            if !opened { self?.present(SFSafariViewController(url: url), animated: true) }
        }
    }

    /// Povezivanje Gmail-a vodi na Google, koji ne radi unutar aplikacije.
    private func connectInSafari(_ url: URL) {
        Task {
            // Prozor se zatvara ručno kad je povezivanje gotovo
            _ = try? await Session.shared.openInSafari(url)
            refresh()
        }
    }
}

// MARK: - Navigacija

extension WebViewController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
    ) {
        if action.shouldPerformDownload { return decisionHandler(.download) }
        guard let url = action.request.url, let scheme = url.scheme,
              let frame = action.targetFrame, frame.isMainFrame
        else { return decisionHandler(.allow) }

        if ["about", "blob", "data"].contains(scheme) { return decisionHandler(.allow) }

        guard AppConfig.isOwn(url) else {
            decisionHandler(.cancel)
            openExternally(url)
            return
        }
        switch url.path() {
        case "/login":
            decisionHandler(.cancel)
            SceneDelegate.current?.signedOut()
        case "/api/google/connect", "/api/accounts/google/connect":
            decisionHandler(.cancel)
            connectInSafari(url)
        default:
            decisionHandler(.allow)
        }
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor response: WKNavigationResponse,
        decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void
    ) {
        let disposition = (response.response as? HTTPURLResponse)?
            .value(forHTTPHeaderField: "Content-Disposition") ?? ""
        let isFile = !response.canShowMIMEType || disposition.hasPrefix("attachment")
        decisionHandler(isFile ? .download : .allow)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        isReady = false
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // Strana bez mosta (npr. greška servera) se svejedno prikazuje
        spinner.stopAnimating()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showLoadError(error)
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        showLoadError(error)
    }

    // iOS je oslobodio memoriju dok je strana bila u pozadini
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        isReady = false
        if view.window == nil || UIApplication.shared.applicationState != .active {
            needsReload = true
        } else {
            reload()
        }
    }

    /// Kad se aplikacija vrati na ekran viewWillAppear se ne zove.
    func becameActive() {
        if needsReload { reload() }
    }

    private func showLoadError(_ error: Error) {
        spinner.stopAnimating()
        let code = (error as NSError).code
        // Prekinuto zbog novog učitavanja ili preuzimanja; strana je i dalje tu
        if code == NSURLErrorCancelled || (error as NSError).domain == WKErrorDomain || code == 102 { return }

        var configuration = UIContentUnavailableConfiguration.empty()
        configuration.image = UIImage(systemName: "wifi.slash")
        configuration.text = "Nema veze"
        configuration.secondaryText = "Strana nije učitana. Proveri internet i pokušaj ponovo."
        configuration.button = .prominentGlass()
        configuration.button.title = "Pokušaj ponovo"
        configuration.buttonProperties.primaryAction = UIAction { [weak self] _ in self?.reload() }
        configuration.background.backgroundColor = UIColor(named: "Background")
        contentUnavailableConfiguration = configuration
    }
}

// MARK: - Dijalozi i novi prozori

extension WebViewController: WKUIDelegate {
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if AppConfig.isOwn(url) {
            navigationController?.pushViewController(WebViewController(path: url.absoluteString), animated: true)
        } else {
            openExternally(url)
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor () -> Void
    ) {
        ask(message, cancel: nil) { _ in completionHandler() }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor (Bool) -> Void
    ) {
        ask(message, cancel: "Otkaži", completion: completionHandler)
    }

    private func ask(_ message: String, cancel: String?, completion: @escaping @MainActor (Bool) -> Void) {
        // Strana u pozadini ne može ništa da pita, a WebKit mora da dobije odgovor
        guard view.window != nil, presentedViewController == nil else { return completion(false) }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        if let cancel {
            alert.addAction(UIAlertAction(title: cancel, style: .cancel) { _ in completion(false) })
        }
        alert.addAction(UIAlertAction(title: "U redu", style: .default) { _ in completion(true) })
        present(alert, animated: true)
    }
}

// MARK: - Preuzimanje fajlova

extension WebViewController: WKDownloadDelegate {
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping @MainActor (URL?) -> Void
    ) {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appending(path: suggestedFilename)
        downloads[download] = file
        completionHandler(file)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: download) else { return }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = view
        present(share, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads[download] = nil
        showError("Fajl nije preuzet. Pokušaj ponovo.")
    }
}

/// WKUserContentController zadržava svog slušaoca zauvek, pa bi bez ovoga
/// svaka zatvorena strana ostala u memoriji.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    private weak var target: WebViewController?

    init(_ target: WebViewController) { self.target = target }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.receive(message)
    }
}
