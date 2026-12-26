import SafariServices
import SwiftUI
import WebKit

/// Die Oberfläche von Allorina. Sie wird beim ersten Start geladen, liegt danach auf dem Gerät und startet auch ohne Netz.
struct WebScreen: View {
    @State private var web = Web.shared

    var body: some View {
        ZStack {
            Color(.systemGroupedBackground)
            WebContainer(view: web.view).opacity(web.state == .ready ? 1 : 0)
            switch web.state {
            case .ready: EmptyView()
            case .loading: ProgressView()
            case .failed:
                ContentUnavailableView {
                    Label("Keine Verbindung", systemImage: "wifi.slash")
                } description: {
                    Text("Beim ersten Start braucht Allorina Internet. Danach gehen deine Listen auch ohne.")
                } actions: {
                    Button("Erneut versuchen") { web.load() }.buttonStyle(.borderedProminent)
                }
            }
        }
    }
}

private struct WebContainer: UIViewRepresentable {
    let view: WKWebView
    func makeUIView(context: Context) -> WKWebView { view }
    func updateUIView(_ view: WKWebView, context: Context) {}
}

@MainActor @Observable
final class Web: NSObject {
    static let shared = Web()
    enum Phase { case loading, ready, failed }
    private(set) var state = Phase.loading
    @ObservationIgnored let view: WKWebView
    @ObservationIgnored private var pending: String?
    @ObservationIgnored private var invitation: String?
    @ObservationIgnored private let haptic = UIImpactFeedbackGenerator(style: .light)

    override init() {
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = "AllorinaApp"
        config.limitsNavigationsToAppBoundDomains = Config.server.scheme == "https" // erlaubt den Offline-Speicher (Service Worker)
        view = WKWebView(frame: .zero, configuration: config)
        super.init()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "allorina")
        view.navigationDelegate = self
        view.uiDelegate = self
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.bounces = false
        view.allowsBackForwardNavigationGestures = true
        view.allowsLinkPreview = false
        #if DEBUG
        view.isInspectable = true
        pending = ProcessInfo.processInfo.environment["ALLORINA_PATH"] // für Bildschirmfotos
        #endif
        load()
    }

    func load() {
        state = .loading
        view.load(URLRequest(url: Config.server.appending(path: "/")))
    }

    /// Springt innerhalb der geladenen App an eine Stelle, zum Beispiel "/l/<Liste>".
    func go(_ hash: String) {
        guard hash.range(of: #"^/[\w/-]*$"#, options: .regularExpression) != nil else { return }
        guard state == .ready else { pending = hash; return }
        view.evaluateJavaScript("location.hash = '#\(hash)'")
    }

    /// Einladungslinks: https://…/#einladung=… oder allorina://einladung/…
    func open(_ url: URL) {
        let text = url.scheme == "allorina" ? "\(url.host() ?? "")=\(url.lastPathComponent)" : (url.fragment() ?? "")
        guard text.range(of: #"^(einladung|geraet)=[\w.-]+$"#, options: .regularExpression) != nil else { return }
        guard state == .ready else { invitation = text; return }
        view.evaluateJavaScript("document.activeElement?.blur(); history.replaceState(null, '', '/#\(text)'); location.reload()")
    }

    private func isHome(_ url: URL) -> Bool {
        url.host() == Config.server.host() && url.port == Config.server.port && (url.path().isEmpty || url.path() == "/")
    }
}

extension Web: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if isHome(url) { return .allow }
        if url.scheme == "mailto" { await UIApplication.shared.open(url) } else { show(url) }
        return .cancel
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { show(url) }
        return nil
    }

    /// Datenschutz, Hilfe und fremde Seiten öffnen in einem eigenen Fenster mit Schließen-Knopf.
    private func show(_ url: URL) {
        guard url.scheme == "https" || url.scheme == "http" else { return }
        var top = view.window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        top?.present(SFSafariViewController(url: url), animated: true)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        state = .ready
        if let text = invitation, let url = URL(string: "allorina://" + text.replacing("=", with: "/")) { invitation = nil; return open(url) }
        if let hash = pending { pending = nil; go(hash) }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { state = .failed }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { state = .failed }
    }

    // iOS räumt bei Speichermangel auf. Dann neu laden statt weiß bleiben.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }
}

extension Web: WKScriptMessageHandlerWithReply {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.frameInfo.isMainFrame, let from = message.frameInfo.request.url, isHome(from),
              let body = message.body as? [String: Any], let type = body["t"] as? String else { return (nil, "abgelehnt") }
        switch type {
        case "tick":
            haptic.impactOccurred()
        case "badge":
            try? await UNUserNotificationCenter.current().setBadgeCount(max(0, body["n"] as? Int ?? 0))
        case "siri":
            SiriKey.save(body["key"] as? String)
        case "push":
            do {
                guard let token = try await Push.shared.token(ask: body["ask"] as? Bool ?? false) else { return (NSNull(), nil) }
                return (["token": token, "dev": Push.isDevelopment], nil)
            } catch { return (nil, error.localizedDescription) }
        default:
            return (nil, "unbekannt")
        }
        return (true, nil)
    }
}
