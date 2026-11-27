import AppKit
import WebKit

@MainActor
final class WorkspaceWindow: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
                             WKScriptMessageHandlerWithReply {
    private let window: NSWindow
    private let web: WKWebView
    private let connect: () async -> Bool
    private let isAppManaged: () -> Bool
    private let voiceShortcut: ([String: Any]) -> [String: Any]
    private var pending: Task<Void, Never>?
    private var dictationPending = false

    init(connect: @escaping () async -> Bool, isAppManaged: @escaping () -> Bool,
         voiceShortcut: @escaping ([String: Any]) -> [String: Any]) {
        self.connect = connect
        self.isAppManaged = isAppManaged
        self.voiceShortcut = voiceShortcut
        let configuration = WKWebViewConfiguration()
        configuration.applicationNameForUserAgent = "SottoDesktop/1"
        web = WKWebView(frame: .zero, configuration: configuration)
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        super.init()
        window.title = "Sotto"
        window.minSize = NSSize(width: 390, height: 470)
        window.isReleasedWhenClosed = false
        window.delegate = self
        web.navigationDelegate = self
        web.uiDelegate = self
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "sottoVoiceShortcut")
        window.contentView = web
        window.center()
    }

    func show(_ url: URL?) {
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        if url == nil, web.url != nil { return }
        let address = url ?? URL(string: "http://127.0.0.1:8799/#overview")!
        pending?.cancel()
        pending = Task { @MainActor in
            if await connect() {
                if !Task.isCancelled {
                    web.load(URLRequest(url: address, cachePolicy: .reloadIgnoringLocalCacheData))
                }
            } else if !Task.isCancelled, window.isVisible {
                let alert = NSAlert()
                alert.messageText = "Sotto 工作台暂未启动"
                alert.informativeText = "请确认本机 Python 可用后重试。"
                alert.addButton(withTitle: "重试")
                alert.addButton(withTitle: "关闭")
                let result = await alert.beginSheetModal(for: window)
                if result == .alertFirstButtonReturn { show(address) }
                else { window.close() }
            }
        }
    }

    func windowWillClose(_ notification: Notification) {
        pending?.cancel()
        dictationPending = false
        NSApp.setActivationPolicy(.accessory)
    }

    func toggleDictation() {
        guard !dictationPending else { return }
        dictationPending = true
        if web.url == nil || web.isLoading {
            show(URL(string: "http://127.0.0.1:8799/#device")!)
        } else {
            show(nil)
            deliverDictation()
        }
    }

    private func deliverDictation() {
        guard dictationPending else { return }
        dictationPending = false
        web.evaluateJavaScript("window.sottoToggleDictation?.()")
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        deliverDictation()
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.name == "sottoVoiceShortcut", message.frameInfo.isMainFrame,
              let address = message.frameInfo.request.url, isWorkspace(address),
              let request = message.body as? [String: Any] else {
            replyHandler(nil, "Invalid shortcut request.")
            return
        }
        replyHandler(voiceShortcut(request), nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if isWorkspace(url) {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated,
               url.scheme == "https" || url.scheme == "http" {
                NSWorkspace.shared.open(url)
            }
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if isWorkspace(url) {
            webView.load(action.request)
        } else if action.navigationType == .linkActivated,
                  url.scheme == "https" || url.scheme == "http" {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin,
                 initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision {
        guard webView === web, window.isVisible, type == .microphone,
              origin.protocol == "http", origin.host == "127.0.0.1", origin.port == 8799,
              let workspaceAddress = webView.url, isWorkspace(workspaceAddress), workspaceAddress.path == "/",
              let frameAddress = frame.request.url, isWorkspace(frameAddress),
              frameAddress.path == (frame.isMainFrame ? "/" : "/voice.html") else { return .deny }
        guard isAppManaged() else { return .prompt }

        // The embedded workspace uses the same macOS permission as Sotto's native audio.
        if SottoMicrophoneIsAuthorized() { return .grant }
        let allowed: Bool = await withCheckedContinuation { continuation in
            SottoRequestMicrophoneAccess { continuation.resume(returning: $0) }
        }
        return allowed && isAppManaged() && window.isVisible && webView.url == workspaceAddress ? .grant : .deny
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard let url = frame.request.url, isWorkspace(url) else {
            completionHandler(nil)
            return
        }
        let picker = NSOpenPanel()
        picker.canChooseFiles = true
        picker.canChooseDirectories = false
        picker.allowsMultipleSelection = parameters.allowsMultipleSelection
        picker.beginSheetModal(for: window) { result in
            completionHandler(result == .OK ? picker.urls : nil)
        }
    }
}
