import SwiftUI
import WebKit

/// Prvo pokretanje WebKit-a traje, pa se obavi unapred, dok se još gleda spisak
@MainActor
enum WebKitWarmup {
    /// Jedno skladište za sve, da bi i proces bio zajednički
    static let store = WKWebsiteDataStore.nonPersistent()
    private static var view: WKWebView?

    static func start() {
        guard view == nil else { return }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = store
        view = WKWebView(frame: .zero, configuration: configuration)
        view?.loadHTMLString("<!doctype html>", baseURL: nil)
    }
}

/// Sadržaj jednog mejla. Mejl je HTML, pa ga kao i Apple Mail crta WebKit, ali
/// iz teksta koji je aplikacija već dobila: bez skripti i bez otvaranja strana.
struct HTMLView: View {
    let html: String
    /// Slike sa interneta odaju pošiljaocu da je mejl otvoren
    var allowsRemoteImages = true

    @State private var height: CGFloat = 40

    var body: some View {
        HTMLContent(html: html, allowsRemoteImages: allowsRemoteImages, height: $height)
            .frame(height: height)
            .clipShape(.rect(cornerRadius: 12, style: .continuous))
    }
}

private struct HTMLContent: UIViewRepresentable {
    let html: String
    let allowsRemoteImages: Bool
    @Binding var height: CGFloat

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = WebKitWarmup.store
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.scrollView.isScrollEnabled = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.isOpaque = false
        view.backgroundColor = .white
        context.coordinator.observe(view) { height = $0 }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        let page = page
        guard context.coordinator.shown != page else { return }
        context.coordinator.shown = page
        view.loadHTMLString(page, baseURL: nil)
    }

    private var page: String {
        """
        <!doctype html><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:\(allowsRemoteImages ? " https:" : "")">
        <style>
          html { color-scheme: light; -webkit-text-size-adjust: 100%; }
          body { margin: 0; padding: 12px 14px; font: 16px/1.5 -apple-system, sans-serif; color: #18181b; background: #fff; overflow-wrap: anywhere; }
          img, video { max-width: 100% !important; height: auto; }
          table { max-width: 100% !important; }
          pre { white-space: pre-wrap; }
          blockquote { margin: 8px 0 8px 2px; padding-left: 10px; border-left: 2px solid #d4d4d8; color: #52525b; }
          a { color: #1447e6; }
          p:first-child { margin-top: 0 } p:last-child { margin-bottom: 0 }
        </style>
        <body>\(html)</body>
        """
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        var shown: String?
        private var observation: NSKeyValueObservation?

        func observe(_ view: WKWebView, _ change: @escaping @MainActor (CGFloat) -> Void) {
            observation = view.scrollView.observe(\.contentSize) { scroll, _ in
                MainActor.assumeIsolated {
                    let height = min(max(scroll.contentSize.height, 24), 20_000)
                    // Izmena stanja usred iscrtavanja nije dozvoljena
                    DispatchQueue.main.async { change(height) }
                }
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor action: WKNavigationAction,
            decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
        ) {
            guard action.navigationType == .linkActivated, let url = action.request.url else {
                return decisionHandler(action.navigationType == .other ? .allow : .cancel)
            }
            decisionHandler(.cancel)
            UIApplication.shared.open(url)
        }
    }
}
