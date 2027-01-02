import PhotosUI
import SwiftUI
import WebKit

/// Tekst mejla sa formatiranjem. Šabloni i potpisi su HTML, pa se uređuju u
/// polju koje HTML čuva tačno kakav jeste; sve oko njega crta aplikacija.
@MainActor
@Observable
final class HTMLEditorModel {
    private(set) var html: String
    private(set) var isEmpty: Bool
    fileprivate(set) var isFocused = false
    fileprivate(set) var formats: Set<String> = []
    /// Otkucano posle „{{”, dok se bira polje
    fileprivate(set) var query: String?
    /// Nešto je izmenjeno od poslednjeg `set`
    private(set) var isDirty = false

    @ObservationIgnored fileprivate weak var view: WKWebView?
    @ObservationIgnored fileprivate var isReady = false

    init(_ html: String = "") {
        self.html = html
        isEmpty = Self.isBlank(html)
    }

    func set(_ html: String) {
        self.html = html
        isEmpty = Self.isBlank(html)
        isDirty = false
        if isReady { call("load", html) }
    }

    func run(_ command: String, _ value: String? = nil) { call("run", command, value) }
    func insert(field key: String) { call("field", key) }
    func insert(text: String) { call("run", "insertText", text) }
    func insert(image: String) { call("image", image) }
    func link(_ address: String) { call("link", address) }
    func focus() {
        view?.becomeFirstResponder()
        call("focus")
    }

    func blur() { view?.endEditing(true) }

    fileprivate func loaded() {
        isReady = true
        call("load", html)
    }

    fileprivate func changed(_ html: String, isEmpty: Bool) {
        guard html != self.html else { return }
        self.html = html
        self.isEmpty = isEmpty
        isDirty = true
    }

    private func call(_ name: String, _ arguments: String?...) {
        let values = arguments.map { $0 as Any? ?? NSNull() }
        guard
            let data = try? JSONSerialization.data(withJSONObject: values),
            let text = String(data: data, encoding: .utf8)
        else { return }
        view?.evaluateJavaScript("editor.\(name)(...\(text))")
    }

    private static func isBlank(_ html: String) -> Bool {
        if html.contains("<img") { return false }
        return html
            .replacingOccurrences(of: "<[^>]*>", with: "", options: .regularExpression)
            .replacingOccurrences(of: "&nbsp;", with: " ")
            .trimmed.isEmpty
    }
}

struct HTMLEditor: View {
    let model: HTMLEditorModel
    var placeholder = "Tekst poruke…"
    var placeholders: [Placeholder] = []

    @State private var photo: PhotosPickerItem?
    @State private var isLinking = false
    @State private var address = ""

    var body: some View {
        EditorContent(model: model, placeholder: placeholder)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if model.isFocused {
                    bar.transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(.snappy(duration: 0.25), value: model.isFocused)
            .onChange(of: photo) {
                guard let item = photo else { return }
                photo = nil
                Task { await insert(item) }
            }
            .alert("Link", isPresented: $isLinking) {
                TextField("https://", text: $address)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                Button("Ubaci") {
                    if let text = address.filled { model.link(text.contains("://") || text.contains("@") ? text : "https://\(text)") }
                    address = ""
                }
                Button("Odustani", role: .cancel) { address = "" }
            }
    }

    private var suggestions: [Placeholder] {
        guard let query = model.query?.lowercased() else { return [] }
        if query.isEmpty { return placeholders }
        return placeholders.filter { $0.key.lowercased().hasPrefix(query) }
            + placeholders.filter {
                !$0.key.lowercased().hasPrefix(query)
                    && "\($0.key) \($0.label)".localizedStandardContains(query)
            }
    }

    @ViewBuilder
    private var bar: some View {
        VStack(spacing: 8) {
            if !suggestions.isEmpty {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(suggestions.prefix(12)) { field in
                            Button(field.label) { model.insert(field: field.key) }.buttonStyle(.glass)
                        }
                    }
                    .padding(.horizontal, 12)
                }
                .scrollIndicators(.hidden)
            }
            HStack(spacing: 0) {
                ScrollView(.horizontal) {
                    HStack(spacing: 2) {
                        if !placeholders.isEmpty {
                            Menu {
                                ForEach(placeholders) { field in
                                    Button {
                                        model.insert(field: field.key)
                                    } label: {
                                        Text(field.label)
                                        Text("{{\(field.key)}}" + (field.example.map { " · \($0)" } ?? ""))
                                    }
                                }
                            } label: {
                                Image(systemName: "curlybraces").frame(width: 40, height: 40)
                            }
                            .accessibilityLabel("Ubaci polje")
                        }
                        format("bold", "bold", "Podebljano")
                        format("italic", "italic", "Kurziv")
                        format("underline", "underline", "Podvučeno")
                        format("insertUnorderedList", "list.bullet", "Lista")
                        format("insertOrderedList", "list.number", "Numerisana lista")
                        Menu {
                            ForEach(Self.sizes, id: \.0) { value, label in
                                Button(label) { model.run("fontSize", value) }
                            }
                        } label: {
                            Image(systemName: "textformat.size").frame(width: 40, height: 40)
                        }
                        .accessibilityLabel("Veličina slova")
                        Menu {
                            Button("Podrazumevana boja") { model.run("resetColor") }
                            ForEach(Self.colors, id: \.0) { value, label in
                                Button(label) { model.run("foreColor", value) }
                            }
                        } label: {
                            Image(systemName: "paintpalette").frame(width: 40, height: 40)
                        }
                        .accessibilityLabel("Boja slova")
                        Button { isLinking = true } label: {
                            Image(systemName: "link").frame(width: 40, height: 40)
                        }
                        .accessibilityLabel("Link")
                        PhotosPicker(selection: $photo, matching: .images) {
                            Image(systemName: "photo").frame(width: 40, height: 40)
                        }
                        .accessibilityLabel("Slika")
                        Button { model.run("removeFormat") } label: {
                            Image(systemName: "eraser").frame(width: 40, height: 40)
                        }
                        .accessibilityLabel("Ukloni formatiranje")
                        Button { model.run("undo") } label: {
                            Image(systemName: "arrow.uturn.backward").frame(width: 40, height: 40)
                        }
                        .accessibilityLabel("Opozovi")
                    }
                    .padding(.horizontal, 8)
                }
                .scrollIndicators(.hidden)
                Button { model.blur() } label: {
                    Image(systemName: "keyboard.chevron.compact.down").frame(width: 48, height: 44)
                }
                .accessibilityLabel("Sakrij tastaturu")
            }
            .tint(.primary)
            .clipShape(.capsule)
            .glassEffect(.regular.interactive(), in: .capsule)
            .padding(.horizontal, 10)
        }
        .padding(.bottom, 8)
    }

    private func format(_ command: String, _ symbol: String, _ label: String) -> some View {
        let isOn = model.formats.contains(command)
        return Button { model.run(command) } label: {
            Image(systemName: symbol)
                .frame(width: 40, height: 40)
                .foregroundStyle(isOn ? Color.accentColor : .primary)
                .background(isOn ? Color.accentColor.opacity(0.15) : .clear, in: .circle)
        }
        .accessibilityLabel(label)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    // Iste vrednosti kao u editoru na sajtu
    private static let sizes = [("2", "Mala"), ("3", "Normalna"), ("5", "Velika"), ("6", "Vrlo velika")]
    private static let colors = [
        ("#000000", "Crna"), ("#4b5563", "Siva"), ("#b91c1c", "Crvena"), ("#ea580c", "Narandžasta"),
        ("#ca8a04", "Žuta"), ("#15803d", "Zelena"), ("#0e7490", "Tirkizna"), ("#1d4ed8", "Plava"),
        ("#6d28d9", "Ljubičasta"), ("#be185d", "Roze"),
    ]

    /// Slika putuje u samom tekstu mejla, pa se prvo smanji (server prima do 1 MB).
    private func insert(_ item: PhotosPickerItem) async {
        guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else {
            return Toast.show("Slika ne može da se učita.", .error)
        }
        let scale = min(1, 1200 / max(image.size.width, image.size.height))
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let small = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        for quality in [0.82, 0.6, 0.4] {
            guard let jpeg = small.jpegData(compressionQuality: quality), jpeg.count < 700_000 else { continue }
            return model.insert(image: "data:image/jpeg;base64,\(jpeg.base64EncodedString())")
        }
        Toast.show("Slika je prevelika.", .error)
    }
}

private struct EditorContent: UIViewRepresentable {
    let model: HTMLEditorModel
    let placeholder: String

    func makeCoordinator() -> Coordinator { Coordinator(model) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = WebKitWarmup.store
        configuration.userContentController.add(Weak(context.coordinator), name: "app")
        let view = EditorWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.scrollView.keyboardDismissMode = .interactive
        view.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        view.isInspectable = true
        #endif
        model.view = view
        view.loadHTMLString(Self.page(placeholder), baseURL: nil)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeAllScriptMessageHandlers()
    }

    private final class EditorWebView: WKWebView {
        // Traka sa formatiranjem je u aplikaciji, pa Safarijeva ne treba
        override var inputAccessoryView: UIView? { nil }
    }

    /// WebKit zadržava onoga kome javlja poruke
    private final class Weak: NSObject, WKScriptMessageHandler {
        weak var target: Coordinator?

        init(_ target: Coordinator) { self.target = target }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            target?.received(message.body)
        }
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        let model: HTMLEditorModel

        init(_ model: HTMLEditorModel) { self.model = model }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { model.loaded() }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor action: WKNavigationAction,
            decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
        ) {
            decisionHandler(action.navigationType == .other ? .allow : .cancel)
        }

        func received(_ body: Any) {
            guard let body = body as? [String: Any], let type = body["type"] as? String else { return }
            switch type {
            case "change": model.changed(body["html"] as? String ?? "", isEmpty: body["empty"] as? Bool ?? false)
            case "focus": model.isFocused = body["on"] as? Bool ?? false
            case "state":
                model.formats = Set(body["formats"] as? [String] ?? [])
                model.query = body["query"] as? String
            default: break
            }
        }
    }

    private static func page(_ placeholder: String) -> String {
        let nonce = UUID().uuidString
        let hint = placeholder.replacingOccurrences(of: "\"", with: "")
        return """
        <!doctype html><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; script-src 'nonce-\(nonce)'">
        <style>
          :root { color-scheme: light dark; -webkit-text-size-adjust: 100%; }
          html, body { margin: 0; min-height: 100%; background: transparent; }
          #e { min-height: 100vh; box-sizing: border-box; padding: 14px 16px 40vh; outline: none;
               font: 17px/1.5 -apple-system, sans-serif; color: #18181b; caret-color: #1447e6; overflow-wrap: anywhere; }
          #e.empty::before { content: "\(hint)"; color: #a1a1aa; position: absolute; pointer-events: none; }
          #e img { max-width: 100%; height: auto; }
          #e table { max-width: 100%; }
          a { color: #1447e6; }
          @media (prefers-color-scheme: dark) { #e { color: #fafafa; caret-color: #5b9bff; } a { color: #5b9bff; } }
        </style>
        <div id="e" contenteditable="true" autocapitalize="sentences"></div>
        <script nonce="\(nonce)">
        const e = document.getElementById("e");
        const post = (message) => webkit.messageHandlers.app.postMessage(message);
        const blank = () => !e.querySelector("img") && !e.textContent.trim();
        let saved = null;
        const changed = () => {
          e.classList.toggle("empty", blank() && !e.querySelector("li"));
          post({ type: "change", html: e.innerHTML, empty: blank() });
        };
        const trigger = () => {
          const s = getSelection();
          if (!s.rangeCount || !s.isCollapsed) return null;
          const r = s.getRangeAt(0), node = r.startContainer;
          if (node.nodeType !== 3) return null;
          const match = /\\{\\{([\\p{L}\\p{N}_]*)$/u.exec(node.textContent.slice(0, r.startOffset));
          return match && { node, offset: r.startOffset, match };
        };
        const restore = () => {
          if (document.activeElement !== e) e.focus();
          if (!saved || !e.contains(saved.commonAncestorContainer)) return;
          const s = getSelection();
          s.removeAllRanges();
          s.addRange(saved);
        };
        const commands = ["bold", "italic", "underline", "insertUnorderedList", "insertOrderedList"];
        document.addEventListener("selectionchange", () => {
          const s = getSelection();
          if (!s.rangeCount || !e.contains(s.anchorNode)) return;
          saved = s.getRangeAt(0).cloneRange();
          const t = trigger();
          post({ type: "state", formats: commands.filter((c) => document.queryCommandState(c)), query: t ? t.match[1] : null });
        });
        e.addEventListener("input", changed);
        e.addEventListener("focus", () => post({ type: "focus", on: true }));
        e.addEventListener("blur", () => post({ type: "focus", on: false }));
        window.editor = {
          load(html) {
            e.innerHTML = html;
            document.execCommand("styleWithCSS", false, "true");
            e.classList.toggle("empty", blank());
            saved = null;
          },
          focus() { e.focus(); },
          run(command, value) {
            restore();
            document.execCommand("styleWithCSS", false, "true");
            if (command === "resetColor") return this.resetColor();
            document.execCommand(command, false, value);
            changed();
          },
          // Izabrani tekst se vraća na boju klijenta primaoca: boja koja se
          // nigde ne koristi označi tačno izabrani deo, pa se samo ona ukloni
          resetColor() {
            if (getSelection().isCollapsed) return;
            document.execCommand("foreColor", false, "#010203");
            for (const node of e.querySelectorAll("[style]")) {
              if (node.style.color !== "rgb(1, 2, 3)") continue;
              node.style.removeProperty("color");
              if (!node.getAttribute("style")) node.removeAttribute("style");
              if (node.tagName === "SPAN" && !node.attributes.length) node.replaceWith(...node.childNodes);
            }
            changed();
          },
          field(key) {
            restore();
            const t = trigger();
            if (t) {
              const r = document.createRange();
              r.setStart(t.node, t.offset - t.match[0].length);
              r.setEnd(t.node, t.offset);
              const s = getSelection();
              s.removeAllRanges();
              s.addRange(r);
            }
            document.execCommand("insertText", false, "{{" + key + "}}");
            changed();
          },
          link(address) {
            restore();
            const url = address.includes("@") && !address.includes("/") ? "mailto:" + address : address;
            if (!getSelection().isCollapsed) document.execCommand("createLink", false, url);
            else {
              const a = document.createElement("a");
              a.href = url;
              a.textContent = address;
              document.execCommand("insertHTML", false, a.outerHTML);
            }
            changed();
          },
          image(source) {
            restore();
            document.execCommand("insertHTML", false, '<img src="' + source + '" style="max-width:100%;height:auto" alt="">');
            changed();
          },
        };
        </script>
        """
    }
}
