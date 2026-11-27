import Foundation

private let captureEndpoint = URL(string: "http://127.0.0.1:8799/api/ai/capture")!
private let capturePollURL = URL(string: "http://127.0.0.1:8799/api/ai/capture?view=companion")!

private struct QuickCapture: Decodable {
    let id: String
    let source: String
    let inOverlay: Bool?

    var needsCompanion: Bool { source == "browser" && inOverlay != true }
}

@MainActor
final class QuickAICaptures {
    private struct ListResponse: Decodable { let captures: [QuickCapture] }
    private struct DraftResponse: Decodable { let capture: QuickCapture }

    private let connect: () async -> Bool
    private let canShow: () -> Bool
    private let show: (String, Bool) -> Void
    private let failed: () -> Void
    private let setUnread: (Bool) -> Void
    private let setAppearance: (DesktopOrbAppearance) -> Void
    private let session = URLSession(configuration: .ephemeral)
    private var polling: Task<Void, Never>?
    private var writing: Task<Void, Never>?
    private var received: Set<String>?
    private var unread: [String] = []
    private var selection: (text: String, application: String)?

    init(connect: @escaping () async -> Bool, canShow: @escaping () -> Bool,
         show: @escaping (String, Bool) -> Void, failed: @escaping () -> Void,
         setUnread: @escaping (Bool) -> Void, setAppearance: @escaping (DesktopOrbAppearance) -> Void) {
        self.connect = connect
        self.canShow = canShow
        self.show = show
        self.failed = failed
        self.setUnread = setUnread
        self.setAppearance = setAppearance
    }

    func start() {
        guard polling == nil else { return }
        polling = Task { [weak self] in
            while !Task.isCancelled, let self {
                async let appearance = DesktopOrbAppearance.fetch(using: session)
                await poll()
                if let current = await appearance { setAppearance(current) }
                try? await Task.sleep(for: .seconds(2))
            }
        }
    }

    func stop() {
        polling?.cancel()
        writing?.cancel()
        session.invalidateAndCancel()
    }

    func prepareSelection(_ selectedText: String, from application: String) -> Bool {
        // Use only content the selected-text service explicitly hands to Sotto.
        guard writing == nil else { return false }
        selection = (String(selectedText.unicodeScalars.prefix(24_001)), application)
        return retrySelection()
    }

    @discardableResult
    func retrySelection() -> Bool {
        guard writing == nil, let selection else { return false }
        writing = Task { [weak self] in
            guard let self else { return }
            let id = await storeDraft(text: selection.text, title: selection.application)
            guard !Task.isCancelled else { return }
            self.writing = nil
            guard let id else {
                self.failed()
                return
            }
            self.selection = nil
            self.show(id, true)
        }
        return true
    }

    @discardableResult
    func showUnread() -> Bool {
        guard let id = unread.first else { return false }
        unread.removeFirst()
        setUnread(!unread.isEmpty)
        show(id, true)
        return true
    }

    private func poll() async {
        let request = URLRequest(url: capturePollURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 2)
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let reply = try? JSONDecoder().decode(ListResponse.self, from: data)
        else { return }
        let browser = reply.captures.filter(\.needsCompanion).map(\.id)
        let ids = Set(browser)
        let firstPoll = received == nil
        let newIDs = browser.filter { received?.contains($0) != true }
        received = ids
        unread.removeAll { !ids.contains($0) }
        unread.insert(contentsOf: newIDs, at: 0)
        if !firstPoll, !newIDs.isEmpty, writing == nil, canShow(), let id = unread.first {
            unread.removeFirst()
            // The originating app keeps keyboard focus until the user clicks the bubble.
            show(id, false)
        }
        setUnread(!unread.isEmpty)
    }

    private func storeDraft(text: String, title: String) async -> String? {
        guard await connect(), !Task.isCancelled else { return nil }
        var request = URLRequest(url: captureEndpoint, timeoutInterval: 8)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONEncoder().encode([
            "action": "draft", "source": "companion", "kind": "selection", "text": text, "title": title
        ])
        guard let (data, response) = try? await session.data(for: request),
              let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              let draft = try? JSONDecoder().decode(DraftResponse.self, from: data)
        else { return nil }
        return draft.capture.id
    }
}
