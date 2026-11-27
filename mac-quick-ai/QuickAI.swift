import AppKit
import Carbon.HIToolbox
import QuartzCore
import WebKit

private let workspaceURL = URL(string: "http://127.0.0.1:8799/#assistant")!
private let homeURL = URL(string: "http://127.0.0.1:8799/#overview")!
private let healthURL = URL(string: "http://127.0.0.1:8799/api/health")!
private let hotKeyID = EventHotKeyID(signature: 0x5354544f, id: 1)
private let voiceHotKeyID = EventHotKeyID(signature: hotKeyID.signature, id: 2)
private let shortcut = "⌥⇧Space"
private let orbVisibleKey = "floatingOrbVisible"
private let orbPositionKey = "floatingOrbPosition"
private let handyMotionKey = "handyVoiceMotionEnabled"

private func assistantURL(capture: String?) -> URL {
    var parts = URLComponents(url: workspaceURL, resolvingAgainstBaseURL: false)!
    parts.queryItems = [URLQueryItem(name: "quick", value: "1"),
                        capture.map { URLQueryItem(name: "capture", value: $0) }
                            ?? URLQueryItem(name: "compose", value: "1")]
    return parts.url!
}

private func historyURL(capture: String? = nil) -> URL {
    var parts = URLComponents(url: workspaceURL, resolvingAgainstBaseURL: false)!
    parts.queryItems = capture.map { [URLQueryItem(name: "capture", value: $0)] }
    parts.fragment = "assistant-captures"
    return parts.url!
}

func isWorkspace(_ url: URL) -> Bool {
    url.scheme == "http" && url.host == "127.0.0.1" && url.port == 8799
        && url.user == nil && url.password == nil
}

private let handleHotKey: EventHandlerUPP = { _, event, context in
    guard let event, let context else { return OSStatus(eventNotHandledErr) }
    var identifier = EventHotKeyID()
    let result = GetEventParameter(
        event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
        nil, MemoryLayout<EventHotKeyID>.size, nil, &identifier)
    guard result == noErr, identifier.signature == hotKeyID.signature else { return OSStatus(eventNotHandledErr) }
    let app = Unmanaged<QuickAIApplication>.fromOpaque(context).takeUnretainedValue()
    switch identifier.id {
    case hotKeyID.id where GetEventKind(event) == UInt32(kEventHotKeyPressed):
        DispatchQueue.main.async { app.togglePanel() }
    case hotKeyID.id: break
    case voiceHotKeyID.id:
        let pressed = GetEventKind(event) == UInt32(kEventHotKeyPressed)
        DispatchQueue.main.async { app.handleDictationShortcut(pressed: pressed) }
    default: return OSStatus(eventNotHandledErr)
    }
    return noErr
}

private final class AssistantPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

private final class FloatingOrbPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    init(content: NSView) {
        super.init(contentRect: content.frame,
                   styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        contentView = content
        backgroundColor = .clear
        isOpaque = false
        hasShadow = false
        isFloatingPanel = true
        hidesOnDeactivate = false
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .canJoinAllApplications, .fullScreenAuxiliary, .ignoresCycle]
        setAccessibilityLabel("Sotto 悬浮球")
    }

    func resizeOrb(_ side: CGFloat) {
        guard frame.width != side else { return }
        let origin = NSPoint(x: frame.midX - side / 2, y: frame.midY - side / 2)
        let screen = self.screen
        setContentSize(NSSize(width: side, height: side))
        if let screen { place(at: origin, on: screen) }
        else { setFrameOrigin(origin) }
    }

    func place(at origin: NSPoint?, on screen: NSScreen?) {
        guard let screen else { return }
        let visible = screen.visibleFrame
        let position = origin ?? NSPoint(x: visible.maxX - frame.width - 20,
                                         y: visible.minY + 20)
        setFrameOrigin(NSPoint(x: max(visible.minX, min(position.x, visible.maxX - frame.width)),
                               y: max(visible.minY, min(position.y, visible.maxY - frame.height))))
    }
}

private final class FloatingOrbView: NSView {
    var onOpen: (() -> Void)?
    var onOpenHome: (() -> Void)?
    var onMove: ((NSPoint) -> Void)?
    var onInteractionEnded: (() -> Void)?
    var voiceLevel: (() -> CGFloat)?

    private let artwork = DesktopOrbArtwork()
    private let unread = CALayer()
    private var grab: (pointer: NSPoint, origin: NSPoint, clicks: Int)?
    private var singleClickTimer: Timer?
    private var dragging = false
    private var animates = false
    private var hover = false
    private var timer: Timer?
    private var tracking: NSTrackingArea?
    private var startTime = ProcessInfo.processInfo.systemUptime
    var isInteracting: Bool { grab != nil }

    init(appearance: DesktopOrbAppearance) {
        let side = appearance.windowSide
        super.init(frame: NSRect(x: 0, y: 0, width: side, height: side))
        wantsLayer = true
        artwork.frame = bounds
        artwork.autoresizingMask = [.width, .height]
        artwork.appearanceStyle = appearance
        addSubview(artwork)
        unread.cornerRadius = 4.5
        unread.backgroundColor = NSColor.systemBlue.cgColor
        unread.borderColor = NSColor.white.cgColor
        unread.borderWidth = 1
        unread.zPosition = 1
        unread.isHidden = true
        layer?.addSublayer(unread)

        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel("打开 Sotto Quick AI")
        setAccessibilityHelp("单击打开快捷问答，双击返回首页，按住拖动")
        toolTip = "单击快问 · 双击回首页 · 按住拖动"
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func layout() {
        super.layout()
        let location = bounds.midX + (bounds.midX - 8) * 0.71
        unread.frame = CGRect(x: location - 4.5, y: location - 4.5, width: 9, height: 9)
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let tracking = NSTrackingArea(rect: .zero, options: [.inVisibleRect, .activeAlways, .mouseEnteredAndExited],
                                      owner: self)
        addTrackingArea(tracking)
        self.tracking = tracking
    }

    override func mouseEntered(with event: NSEvent) { hover = true }
    override func mouseExited(with event: NSEvent) { hover = false }

    func apply(_ appearance: DesktopOrbAppearance) {
        guard !isInteracting, artwork.appearanceStyle != appearance else { return }
        artwork.appearanceStyle = appearance
        (window as? FloatingOrbPanel)?.resizeOrb(appearance.windowSide)
        updateAnimation()
    }

    func setAnimating(_ enabled: Bool) {
        animates = enabled
        updateAnimation()
    }

    func setCaptureUnread(_ visible: Bool) {
        unread.isHidden = !visible
        setAccessibilityLabel(visible ? "Sotto Quick AI，有新快照" : "打开 Sotto Quick AI")
    }

    private func updateAnimation() {
        guard animates && !dragging && artwork.appearanceStyle.animates
                && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
            timer?.invalidate()
            timer = nil
            artwork.emphasis = 0
            artwork.voiceLevel = 0
            return
        }
        guard timer == nil else { return }
        startTime = ProcessInfo.processInfo.systemUptime - artwork.phase
        let timer = Timer(timeInterval: 1 / 24, repeats: true) { [weak self] _ in
            self?.advance()
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    private func advance() {
        artwork.phase = ProcessInfo.processInfo.systemUptime - startTime
        let target: CGFloat = grab != nil ? 1 : hover ? 0.74 : 0
        artwork.emphasis += (target - artwork.emphasis) * 0.17
        let level = voiceLevel?() ?? 0
        artwork.voiceLevel += (level - artwork.voiceLevel) * (level > artwork.voiceLevel ? 0.50 : 0.22)
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func accessibilityPerformPress() -> Bool {
        guard let onOpen else { return false }
        cancelPendingClick()
        onOpen()
        return true
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        let local = convert(point, from: superview)
        return NSBezierPath(ovalIn: bounds.insetBy(dx: 6, dy: 6)).contains(local) ? self : nil
    }

    override func resetCursorRects() {
        addCursorRect(bounds.insetBy(dx: 8, dy: 8), cursor: .openHand)
    }

    override func mouseDown(with event: NSEvent) {
        guard let window else { return }
        cancelPendingClick()
        grab = (window.convertPoint(toScreen: event.locationInWindow), window.frame.origin, event.clickCount)
    }

    override func mouseDragged(with event: NSEvent) {
        guard let grab, let panel = window as? FloatingOrbPanel else { return }
        let pointer = panel.convertPoint(toScreen: event.locationInWindow)
        let dx = pointer.x - grab.pointer.x
        let dy = pointer.y - grab.pointer.y
        guard dragging || hypot(dx, dy) >= 4 else { return }
        if !dragging {
            dragging = true
            updateAnimation()
            NSCursor.closedHand.push()
        }
        let screen = NSScreen.screens.first { $0.frame.contains(pointer) } ?? panel.screen
        panel.place(at: NSPoint(x: grab.origin.x + dx, y: grab.origin.y + dy), on: screen)
    }

    override func mouseUp(with event: NSEvent) {
        guard let grab else { return }
        self.grab = nil
        if dragging {
            dragging = false
            NSCursor.pop()
            updateAnimation()
            if let window { onMove?(window.frame.origin) }
        } else if grab.clicks == 2 {
            onOpenHome?()
        } else if grab.clicks == 1 {
            singleClickTimer = Timer.scheduledTimer(withTimeInterval: NSEvent.doubleClickInterval, repeats: false) {
                [weak self] _ in
                MainActor.assumeIsolated {
                    self?.singleClickTimer = nil
                    self?.onOpen?()
                }
            }
        }
        onInteractionEnded?()
    }

    func cancelPendingClick() {
        singleClickTimer?.invalidate()
        singleClickTimer = nil
    }
}

@MainActor
private final class LocalPreview {
    private var ownedProcess: Process?

    var isAppManaged: Bool { ownedProcess?.isRunning == true }

    func connect() async -> Bool {
        if await isReady() { return true }
        if ownedProcess?.isRunning != true { start() }
        for _ in 0..<12 {
            try? await Task.sleep(for: .milliseconds(260))
            if Task.isCancelled { return false }
            if await isReady() { return true }
        }
        return false
    }

    private func isReady() async -> Bool {
        let request = URLRequest(url: healthURL, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 0.8)
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              let response = response as? HTTPURLResponse, response.statusCode == 200,
              let status = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        else { return false }
        return status["product"] as? String == "Sotto"
    }

    private func start() {
        guard let workspace = Bundle.main.resourceURL?.appendingPathComponent("Workspace", isDirectory: true)
        else { return }
        let server = workspace.appendingPathComponent("server.py")
        let files = FileManager.default
        let candidates = ["/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"]
        guard files.isReadableFile(atPath: server.path),
              let python = candidates.first(where: { files.isExecutableFile(atPath: $0) })
        else { return }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: python)
        process.currentDirectoryURL = workspace
        process.arguments = ["-B", server.path, "--host", "127.0.0.1", "--port", "8799"]
        var environment = ProcessInfo.processInfo.environment
        environment["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + (environment["PATH"] ?? "/usr/bin:/bin")
        process.environment = environment
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        do {
            try process.run()
            ownedProcess = process
        } catch {
            ownedProcess = nil
        }
    }

    func stop() {
        if ownedProcess?.isRunning == true { ownedProcess?.terminate() }
    }

}

@MainActor
private final class QuickAIApplication: NSObject, NSApplicationDelegate, WKNavigationDelegate,
                                        WKUIDelegate, WKScriptMessageHandler, NSWindowDelegate, NSMenuItemValidation {
    private let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let preview = LocalPreview()
    private lazy var workspace = WorkspaceWindow(
        connect: { [weak self] in await self?.preview.connect() ?? false },
        isAppManaged: { [weak self] in self?.preview.isAppManaged == true },
        voiceShortcut: { [weak self] request in self?.voiceShortcutMessage(request) ?? ["error": "unavailable"] })
    private let preferences = UserDefaults.standard
    private var panel: AssistantPanel?
    private var orb: FloatingOrbPanel?
    private var orbView: FloatingOrbView?
    private var web: WKWebView?
    private var placeholder: NSView?
    private var placeholderTitle: NSTextField?
    private var retryButton: NSButton?
    private var hotKey: EventHotKeyRef?
    private var voiceHotKey: EventHotKeyRef?
    private var hotKeyHandler: EventHandlerRef?
    private var voiceShortcut = VoiceShortcut.standard
    private var voiceShortcutError: String?
    private var voiceShortcutHeld = false
    private var keyMonitor: Any?
    private var loading: Task<Void, Never>?
    private var loadingNavigation: WKNavigation?
    private var didLoad = false
    private let smokeTest = CommandLine.arguments.contains("--smoke-test")
    private var activeCaptureID: String?
    private var captureUnread = false
    private var orbAppearance = DesktopOrbAppearance.standard
    private let handyVoice = HandyVoiceMeter()
    private lazy var captures = QuickAICaptures(
        connect: { [weak self] in await self?.preview.connect() ?? false },
        canShow: { [weak self] in self?.panel?.isVisible != true },
        show: { [weak self] id, activate in
            self?.showPanel(initialCapture: id, activates: activate)
        },
        failed: { [weak self] in self?.showSelectionError() },
        setUnread: { [weak self] value in
            self?.captureUnread = value
            self?.orbView?.setCaptureUnread(value)
        },
        setAppearance: { [weak self] appearance in
            self?.orbAppearance = appearance
            self?.orbView?.apply(appearance)
            self?.updateHandyVoice()
        }
    )

    func applicationDidFinishLaunching(_ notification: Notification) {
        preferences.register(defaults: [orbVisibleKey: true])
        setupStatusItem()
        setupEditingMenu()
        registerHotKey()
        if !smokeTest {
            NSApp.servicesProvider = self
            NSUpdateDynamicServices()
            captures.start()
        }
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(displayOptionsChanged),
            name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
        if smokeTest || preferences.bool(forKey: orbVisibleKey) { showOrb() }
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            if event.keyCode == kVK_Escape, let self {
                if let panel = self.panel, panel.isKeyWindow && event.window === panel && panel.attachedSheet == nil {
                    self.hidePanel()
                    return nil
                }
            }
            return event
        }
        if smokeTest || !CommandLine.arguments.contains("--background") {
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                if self.smokeTest { self.showPanel() }
                else { self.openWorkspace() }
            }
        }
        if smokeTest {
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(10))
                self.finishSmoke(false, "timeout waiting for the assistant panel")
            }
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openWorkspace()
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        loading?.cancel()
        orbView?.cancelPendingClick()
        orbView?.setAnimating(false)
        handyVoice.setMonitoring(false)
        if !smokeTest { captures.stop() }
        preview.stop()
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        if let keyMonitor { NSEvent.removeMonitor(keyMonitor) }
        if let hotKey { UnregisterEventHotKey(hotKey) }
        if let voiceHotKey { UnregisterEventHotKey(voiceHotKey) }
        if let hotKeyHandler { RemoveEventHandler(hotKeyHandler) }
    }

    private func setupStatusItem() {
        guard let button = status.button else { return }
        let brandURL = Bundle.main.url(forResource: "brand", withExtension: "svg",
                                       subdirectory: "Workspace/web/workspace")
        button.image = brandURL.flatMap(NSImage.init(contentsOf:))
        button.image?.size = NSSize(width: 18, height: 18)
        button.image?.isTemplate = true
        button.imagePosition = .imageOnly
        button.target = self
        button.action = #selector(statusClicked)
        button.sendAction(on: [.leftMouseUp, .rightMouseUp])
        button.setAccessibilityLabel("Sotto Quick AI")
    }

    private func setupEditingMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        if HandyVoiceMeter.isSupported {
            addMenuItem(appMenu, "Handy 语音动效", #selector(toggleHandyVoice))
            appMenu.addItem(.separator())
        }
        appMenu.addItem(withTitle: "退出 Sotto", action: #selector(NSApplication.terminate(_:)),
                        keyEquivalent: "q").target = NSApp
        appItem.submenu = appMenu
        main.addItem(appItem)

        let editItem = NSMenuItem(title: "编辑", action: nil, keyEquivalent: "")
        let edit = NSMenu(title: "编辑")
        edit.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        main.addItem(editItem)
        NSApp.mainMenu = main
    }

    private func registerHotKey() {
        let target = GetApplicationEventTarget()
        let events = [kEventHotKeyPressed, kEventHotKeyReleased].map {
            EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32($0))
        }
        let installed = InstallEventHandler(target, handleHotKey, events.count, events,
                                            Unmanaged.passUnretained(self).toOpaque(), &hotKeyHandler)
        if installed == noErr {
            let registered = RegisterEventHotKey(UInt32(kVK_Space), UInt32(optionKey | shiftKey), hotKeyID,
                                                 target, 0, &hotKey)
            if registered != noErr { hotKey = nil }
        }
        status.button?.toolTip = hotKey == nil ? "Sotto Quick AI" : "Sotto Quick AI · " + shortcut
        if let saved = preferences.dictionary(forKey: VoiceShortcut.preferenceKey).flatMap(VoiceShortcut.init) {
            voiceShortcut = saved
        }
        if !smokeTest { voiceShortcutError = registerVoiceShortcut(voiceShortcut) }
    }

    private func registerVoiceShortcut(_ binding: VoiceShortcut) -> String? {
        if binding.conflictsWithHandy() { return "handy-conflict" }
        if binding.isQuickAI { return "quick-conflict" }
        guard hotKeyHandler != nil else { return "unavailable" }
        if voiceHotKey != nil && binding == voiceShortcut { return nil }

        var replacement: EventHotKeyRef?
        let status = RegisterEventHotKey(binding.keyCode, binding.carbonModifiers, voiceHotKeyID,
                                         GetApplicationEventTarget(), OptionBits(kEventHotKeyExclusive), &replacement)
        guard status == noErr, let replacement else { return "occupied" }
        if let voiceHotKey { UnregisterEventHotKey(voiceHotKey) }
        voiceHotKey = replacement
        voiceShortcutHeld = false
        return nil
    }

    private func voiceShortcutMessage(_ request: [String: Any]) -> [String: Any] {
        switch request["action"] as? String {
        case "read": break
        case "write":
            guard let binding = VoiceShortcut(request) else { return ["error": "invalid"] }
            if let error = registerVoiceShortcut(binding) { return ["error": error] }
            voiceShortcut = binding
            voiceShortcutError = nil
            preferences.set(binding.publicValue, forKey: VoiceShortcut.preferenceKey)
        default: return ["error": "invalid"]
        }
        var response: [String: Any] = ["binding": voiceShortcut.publicValue]
        if let issue = voiceShortcutError ?? (voiceShortcut.conflictsWithHandy() ? "handy-conflict" : nil) {
            response["warning"] = issue
        }
        return response
    }

    fileprivate func handleDictationShortcut(pressed: Bool) {
        if !pressed {
            voiceShortcutHeld = false
            return
        }
        guard !voiceShortcutHeld, !voiceShortcut.conflictsWithHandy() else { return }
        voiceShortcutHeld = true
        hidePanel()
        workspace.toggleDictation()
    }

    @objc private func statusClicked() {
        guard let button = status.button else { return }
        let event = NSApp.currentEvent
        if event?.type == .rightMouseUp || event?.modifierFlags.contains(.control) == true {
            let menu = NSMenu()
            addMenuItem(menu, hotKey == nil ? "打开浮窗" : "打开浮窗 · " + shortcut, #selector(togglePanel))
            addMenuItem(menu, "快捷键与外观设置", #selector(openWorkspaceSettings))
            addMenuItem(menu, orb?.isVisible == true ? "隐藏桌面悬浮球" : "显示桌面悬浮球", #selector(toggleOrb))
            if HandyVoiceMeter.isSupported {
                addMenuItem(menu, "Handy 语音动效", #selector(toggleHandyVoice))
            }
            addMenuItem(menu, "查看 AI 快照", #selector(openCaptureSnapshot))
            addMenuItem(menu, "打开 Sotto 工作台", #selector(openWorkspace))
            addMenuItem(menu, "重新连接", #selector(reconnect))
            menu.addItem(.separator())
            addMenuItem(menu, "退出 Sotto Quick AI", #selector(quit))
            menu.popUp(positioning: nil, at: NSPoint(x: 0, y: -3), in: button)
        } else {
            togglePanel()
        }
    }

    private func addMenuItem(_ menu: NSMenu, _ title: String, _ selector: Selector) {
        menu.addItem(withTitle: title, action: selector, keyEquivalent: "").target = self
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(toggleHandyVoice) {
            item.state = preferences.bool(forKey: handyMotionKey) ? .on : .off
        }
        return true
    }

    private func showOrb() {
        if orb == nil {
            let view = FloatingOrbView(appearance: orbAppearance)
            view.onOpen = { [weak self] in
                guard let self else { return }
                if self.panel?.isVisible == true {
                    if self.panel?.isKeyWindow == true { self.hidePanel() }
                    else { self.showPanel() }
                    return
                }
                if !self.smokeTest, self.captures.showUnread() { return }
                self.showPanel()
            }
            view.onOpenHome = { [weak self] in
                guard let self else { return }
                self.hidePanel()
                self.workspace.show(homeURL)
            }
            view.onMove = { [weak self] point in
                guard let self, !self.smokeTest else { return }
                self.preferences.set(NSStringFromPoint(point), forKey: orbPositionKey)
            }
            view.onInteractionEnded = { [weak self] in
                guard let self else { return }
                self.orbView?.apply(self.orbAppearance)
            }
            view.voiceLevel = { [weak self] in self?.handyVoice.level ?? 0 }
            orb = FloatingOrbPanel(content: view)
            orbView = view
            view.setCaptureUnread(captureUnread)
        }
        restoreOrbPosition()
        orb?.orderFrontRegardless()
        orbView?.setAnimating(true)
        updateHandyVoice()
    }

    private func hideOrb() {
        orbView?.cancelPendingClick()
        hidePanel()
        orbView?.setAnimating(false)
        orb?.orderOut(nil)
        updateHandyVoice()
    }

    private func updateHandyVoice() {
        handyVoice.setMonitoring(!smokeTest && preferences.bool(forKey: handyMotionKey)
            && orb?.isVisible == true && orbAppearance.response > 0 && orbAppearance.animates
            && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
    }

    @objc private func toggleHandyVoice() {
        if preferences.bool(forKey: handyMotionKey) {
            preferences.set(false, forKey: handyMotionKey)
            updateHandyVoice()
            return
        }
        Task { @MainActor in
            guard await handyVoice.authorize() else {
                let alert = NSAlert()
                alert.messageText = "Handy 语音动效需要麦克风权限"
                alert.informativeText = "语音动效只在 Handy 听写时读取音量。可以在系统设置的「隐私与安全性 → 麦克风」中调整权限。"
                alert.runModal()
                return
            }
            preferences.set(true, forKey: handyMotionKey)
            updateHandyVoice()
        }
    }

    @objc private func toggleOrb() {
        let show = orb?.isVisible != true
        if !smokeTest { preferences.set(show, forKey: orbVisibleKey) }
        if show { showOrb() }
        else { hideOrb() }
    }

    func applicationDidChangeScreenParameters(_ notification: Notification) {
        if orb?.isVisible == true { restoreOrbPosition() }
    }

    private func restoreOrbPosition() {
        guard let orb else { return }
        if let position = preferences.string(forKey: orbPositionKey).map(NSPointFromString) {
            let center = NSPoint(x: position.x + orb.frame.width / 2, y: position.y + orb.frame.height / 2)
            if let screen = NSScreen.screens.first(where: { $0.frame.contains(center) }) {
                orb.place(at: position, on: screen)
                return
            }
        }
        let screen = NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? NSScreen.main
        orb.place(at: nil, on: screen)
    }

    @objc private func displayOptionsChanged() {
        orbView?.setAnimating(orb?.isVisible == true)
        updateHandyVoice()
    }

    @objc func togglePanel() {
        if panel?.isVisible == true { hidePanel() }
        else { showPanel() }
    }

    private func showPanel(initialCapture: String? = nil, activates: Bool = true) {
        if panel == nil { makePanel() }
        guard let panel else { return }
        if !panel.isVisible {
            positionPanel(panel, nearPointer: initialCapture != nil && activates)
        }
        let targetCapture = initialCapture ?? activeCaptureID
        if activeCaptureID != targetCapture {
            stopNavigation()
            didLoad = false
            activeCaptureID = targetCapture
        }
        if activates {
            panel.makeKeyAndOrderFront(nil)
        } else {
            panel.orderFrontRegardless()
        }
        if didLoad {
            web?.evaluateJavaScript("""
                if (!document.querySelector('#sotto-capture-popup')?.open) {
                    window.sottoShowCapture?.(new URLSearchParams(location.search).get('capture'));
                }
                """) { [weak self] _, _ in self?.focusComposer() }
        } else if loading == nil { connect() }
    }

    private func positionPanel(_ panel: NSPanel, nearPointer: Bool) {
        let pointer = NSEvent.mouseLocation
        let anchor = !nearPointer && orb?.isVisible == true ? orb?.frame : nil
        let location = anchor.map { NSPoint(x: $0.midX, y: $0.midY) } ?? pointer
        guard let screen = NSScreen.screens.first(where: { $0.frame.contains(location) }) ?? NSScreen.main
        else { return }
        let visible = screen.visibleFrame
        let x = anchor.map { $0.midX > visible.midX ? $0.minX - panel.frame.width - 10 : $0.maxX + 10 }
            ?? pointer.x + 16
        let y = anchor.map { $0.midY - panel.frame.height / 2 } ?? pointer.y - panel.frame.height - 12
        panel.setFrameOrigin(NSPoint(x: max(visible.minX + 8, min(x, visible.maxX - panel.frame.width - 8)),
                                     y: max(visible.minY + 8, min(y, visible.maxY - panel.frame.height - 8))))
    }

    private func hidePanel() {
        panel?.orderOut(nil)
    }

    @objc private func closeQuickPanel() { hidePanel() }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        hidePanel()
        return false
    }

    func windowDidBecomeKey(_ notification: Notification) {
        if didLoad { focusComposer() }
    }

    private func makePanel() {
        let panel = AssistantPanel(contentRect: NSRect(x: 0, y: 0, width: 408, height: 292),
                                   styleMask: [.titled, .closable, .resizable, .utilityWindow,
                                               .fullSizeContentView, .nonactivatingPanel],
                                   backing: .buffered, defer: false)
        panel.title = "Sotto Quick AI"
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.standardWindowButton(.closeButton)?.isHidden = true
        panel.standardWindowButton(.miniaturizeButton)?.isHidden = true
        panel.standardWindowButton(.zoomButton)?.isHidden = true
        panel.isFloatingPanel = true
        panel.hidesOnDeactivate = false
        panel.level = .floating
        panel.becomesKeyOnlyIfNeeded = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        panel.contentMinSize = NSSize(width: 330, height: 250)
        panel.tabbingMode = .disallowed
        panel.delegate = self
        panel.center()

        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.userContentController.add(self, name: "sottoQuick")
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isHidden = true
        web.translatesAutoresizingMaskIntoConstraints = false

        let container = NSView()
        let title = NSTextField(labelWithString: "正在打开 Sotto AI…")
        title.font = .systemFont(ofSize: 14, weight: .medium)
        let retry = NSButton(title: "重试", target: self, action: #selector(reconnect))
        retry.bezelStyle = .rounded
        retry.isHidden = true
        let close = NSButton(title: "关闭", target: self, action: #selector(closeQuickPanel))
        close.bezelStyle = .rounded
        let controls = NSStackView(views: [retry, close])
        let placeholder = NSStackView(views: [title, controls])
        placeholder.orientation = .vertical
        placeholder.alignment = .centerX
        placeholder.spacing = 12
        placeholder.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(web)
        container.addSubview(placeholder)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            web.topAnchor.constraint(equalTo: container.topAnchor),
            web.bottomAnchor.constraint(equalTo: container.bottomAnchor),
            placeholder.centerXAnchor.constraint(equalTo: container.centerXAnchor),
            placeholder.centerYAnchor.constraint(equalTo: container.centerYAnchor),
        ])
        panel.contentView = container
        self.panel = panel
        self.web = web
        self.placeholder = placeholder
        placeholderTitle = title
        retryButton = retry
    }

    private func connect() {
        placeholderTitle?.stringValue = "正在打开 Sotto AI…"
        retryButton?.isHidden = true
        placeholder?.isHidden = false
        web?.isHidden = true
        loading = Task { @MainActor in
            let ready = await preview.connect()
            guard !Task.isCancelled else { return }
            guard ready, let navigation = web?.load(URLRequest(
                url: assistantURL(capture: activeCaptureID),
                cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8
            )) else {
                loading = nil
                showConnectionError()
                return
            }
            loadingNavigation = navigation
            try? await Task.sleep(for: .seconds(8))
            guard !Task.isCancelled else { return }
            stopNavigation()
            showConnectionError()
        }
    }

    private func stopNavigation() {
        loading?.cancel()
        loading = nil
        loadingNavigation = nil
        web?.stopLoading()
    }

    private func showSelectionError() {
        showPanel()
        stopNavigation()
        didLoad = false
        web?.isHidden = true
        placeholder?.isHidden = false
        placeholderTitle?.stringValue = "选中的文字暂未送达 Sotto"
        retryButton?.isHidden = false
    }

    private func showConnectionError() {
        placeholderTitle?.stringValue = "Sotto 暂未连接"
        retryButton?.isHidden = false
        if smokeTest { finishSmoke(false, "the local assistant is unavailable") }
    }

    @objc private func reconnect() {
        guard loading == nil else { return }
        if !smokeTest, captures.retrySelection() { return }
        didLoad = false
        showPanel()
        if loading == nil { connect() }
    }

    @objc private func openWorkspace() {
        hidePanel()
        workspace.show(nil)
    }

    @objc private func openCaptureSnapshot() {
        if !captures.showUnread() {
            workspace.show(historyURL())
        }
    }

    @objc private func openWorkspaceSettings() {
        hidePanel()
        workspace.show(URL(string: "http://127.0.0.1:8799/#settings")!)
    }

    @objc(analyzeSelection:userData:error:)
    func analyzeSelection(_ pasteboard: NSPasteboard, userData: String?,
                          error: AutoreleasingUnsafeMutablePointer<NSString?>?) {
        guard let selectedText = pasteboard.string(forType: .string)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !selectedText.isEmpty else {
            error?.pointee = "请先选中需要分析的文字。"
            return
        }
        let app = NSWorkspace.shared.frontmostApplication
        let application = app == .current ? "" : app?.localizedName ?? ""
        if !captures.prepareSelection(selectedText, from: application) {
            error?.pointee = "Sotto 正在接收上一条请求，请稍后再试。"
        }
    }

    @objc private func quit() { NSApp.terminate(nil) }

    private func focusComposer() {
        guard let panel, let web, panel.isVisible, panel.isKeyWindow else { return }
        panel.makeFirstResponder(web)
        web.evaluateJavaScript("""
            (() => {
                const focus = (remaining) => {
                    const input = document.querySelector('[data-capture-prompt], .sa-input');
                    if (document.hasFocus() && !input?.disabled) input?.focus({preventScroll:true});
                    if ((!input || document.activeElement !== input) && remaining > 0) {
                        requestAnimationFrame(() => focus(remaining - 1));
                    }
                };
                requestAnimationFrame(() => focus(30));
            })();
            """)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard navigation === loadingNavigation else { return }
        loading?.cancel()
        loadingNavigation = nil
        loading = Task { @MainActor in
            // Navigation completes before a module script necessarily mounts its dialog.
            let ready = """
                !!document.querySelector('#sotto-capture-popup[open] [data-capture-prompt]')
                """
            for _ in 0..<15 {
                let result = try? await webView.evaluateJavaScript(ready)
                guard !Task.isCancelled else { return }
                if result as? Bool == true {
                    loading = nil
                    didLoad = true
                    placeholder?.isHidden = true
                    webView.isHidden = false
                    focusComposer()
                    if smokeTest { testPanel(webView) }
                    return
                }
                try? await Task.sleep(for: .milliseconds(100))
            }
            guard !Task.isCancelled else { return }
            loading = nil
            showConnectionError()
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard navigation === loadingNavigation else { return }
        loading?.cancel()
        loading = nil
        loadingNavigation = nil
        showConnectionError()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        guard navigation === loadingNavigation else { return }
        loading?.cancel()
        loading = nil
        loadingNavigation = nil
        didLoad = false
        showConnectionError()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        didLoad = false
        loading?.cancel()
        loading = nil
        loadingNavigation = nil
        if panel?.isVisible == true { connect() }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, isWorkspace(url) else {
            decisionHandler(.cancel)
            return
        }
        let quick = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
            .contains { $0.name == "quick" && $0.value == "1" } == true
        if action.targetFrame?.isMainFrame != true || (url.path == "/" && quick) {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated {
                hidePanel()
                workspace.show(url)
            }
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, isWorkspace(url) {
            hidePanel()
            workspace.show(url)
        }
        return nil
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, let panel, panel.isVisible else {
            completionHandler(nil)
            return
        }
        let open = NSOpenPanel()
        open.allowsMultipleSelection = parameters.allowsMultipleSelection
        open.canChooseDirectories = false
        open.beginSheetModal(for: panel) { result in
            completionHandler(result == .OK ? open.urls : nil)
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, isWorkspace(url) else { return }
        let arguments = message.body as? [String: Any]
        let command = (message.body as? String) ?? (arguments?["command"] as? String)
        switch command {
        case "close": hidePanel()
        case "expand":
            if let capture = arguments?["capture"] as? String,
               capture.range(of: "^[a-f0-9]{32}$", options: .regularExpression) != nil {
                hidePanel()
                workspace.show(historyURL(capture: capture))
            } else if arguments?["view"] as? String == "assistant-captures" {
                hidePanel()
                workspace.show(historyURL())
            } else { openWorkspace() }
        default: break
        }
    }

    private func testPanel(_ webView: WKWebView) {
        Task { @MainActor in
            for _ in 0..<12 {
                let ready = try? await webView.evaluateJavaScript("Boolean(document.querySelector('[data-capture-prompt], textarea.sa-input'))")
                if ready as? Bool == true { break }
                try? await Task.sleep(for: .milliseconds(150))
            }
            self.focusComposer()
            try? await Task.sleep(for: .milliseconds(200))
            self.sendTestKey(keyCode: 0, characters: "a")
            try? await Task.sleep(for: .milliseconds(200))
            let answer = try? await webView.evaluateJavaScript("""
                const input = document.querySelector('[data-capture-prompt], textarea.sa-input');
                [Boolean(input), input === document.activeElement, input?.value === 'a', document.hasFocus()];
                """)
            await testPanelKeys(checks: answer as? [Bool] ?? [])
        }
    }

    private func testPanelKeys(checks: [Bool]) async {
        let focused = checks.count == 4 && checks[0] && checks[1] && checks[2]
        let registered = hotKey != nil
        let shown = status.button != nil && panel?.isVisible == true && panel?.isKeyWindow == true
        let systemEvents = registered && CGPreflightPostEventAccess()
        guard sendTestHotKey(systemEvent: systemEvents) else {
            finishSmoke(false, "could not dispatch test hotkey")
            return
        }
        try? await Task.sleep(for: .milliseconds(250))
        let hotKeyHid = panel?.isVisible == false
        let anotherAppFrontmost = NSWorkspace.shared.frontmostApplication.map { $0 != .current } ?? false
        guard sendTestHotKey(systemEvent: systemEvents) else {
            finishSmoke(false, "could not dispatch second test hotkey")
            return
        }
        try? await Task.sleep(for: .milliseconds(250))
        let hotKeyOpened = panel?.isVisible == true
        sendTestKey(keyCode: UInt16(kVK_Escape), characters: "\u{1b}")
        try? await Task.sleep(for: .milliseconds(200))
        let escapeHid = panel?.isVisible == false
        let orbChecks = await testOrb()
        finishSmoke(focused && registered && shown && hotKeyHid && hotKeyOpened && escapeHid && orbChecks.passed,
            "quick route, input focus, typing, document focus=\(checks) " +
            "global shortcut registered=\(registered) key panel shown=\(shown) " +
            "system keystroke=\(systemEvents) hotkey hides=\(hotKeyHid) another app frontmost=\(anotherAppFrontmost) " +
            "hotkey opens=\(hotKeyOpened) Escape hides=\(escapeHid) \(orbChecks.detail)")
    }

    private func testOrb() async -> (passed: Bool, detail: String) {
        guard let orb, let orbView, let screen = orb.screen else { return (false, "desktop orb missing") }
        let visibleOnDesktop = orb.isVisible && !orb.isKeyWindow && !orb.canBecomeKey && !orb.hidesOnDeactivate
            && orb.collectionBehavior.contains([.canJoinAllSpaces, .canJoinAllApplications, .fullScreenAuxiliary])
        let origin = orb.frame.origin
        let offset = orb.frame.midX > screen.visibleFrame.midX ? -30.0 : 30.0
        let center = NSPoint(x: 31, y: 31)
        guard let down = testOrbEvent(.leftMouseDown, at: center),
              let drag = testOrbEvent(.leftMouseDragged, at: NSPoint(x: 31 + offset, y: 31)),
              let up = testOrbEvent(.leftMouseUp, at: center),
              let doubleDown = testOrbEvent(.leftMouseDown, at: center, clicks: 2),
              let doubleUp = testOrbEvent(.leftMouseUp, at: center, clicks: 2)
        else { return (false, "could not create test mouse events") }
        orbView.mouseDown(with: down)
        orbView.mouseDragged(with: drag)
        orbView.mouseUp(with: up)
        let moved = abs(orb.frame.origin.x - origin.x - offset) < 1 && panel?.isVisible == false
        toggleOrb()
        let hidden = !orb.isVisible
        toggleOrb()
        let shownAgain = orb.isVisible
        orbView.mouseDown(with: down)
        orbView.mouseUp(with: up)
        try? await Task.sleep(for: .seconds(NSEvent.doubleClickInterval + 0.1))
        let clicked = panel?.isVisible == true && panel?.isKeyWindow == true && orb.isVisible && !orb.isKeyWindow
        let opensOnlyQuickPanel = !NSApp.windows.contains { $0.title == "Sotto" && $0.isVisible }
        let clickedClose = try? await web?.evaluateJavaScript("""
            Boolean(document.querySelector('#sotto-capture-popup [aria-label="关闭快捷问答"], #sotto-capture-popup [aria-label="Close quick chat"]')
                ?.dispatchEvent(new MouseEvent('click', {bubbles:true})))
            """)
        try? await Task.sleep(for: .milliseconds(150))
        let buttonClosedPanel = clickedClose as? Bool == true && panel?.isVisible == false
        orbView.mouseDown(with: down)
        orbView.mouseUp(with: up)
        try? await Task.sleep(for: .seconds(NSEvent.doubleClickInterval + 0.2))
        let reopenedDialog = try? await web?.evaluateJavaScript("!!document.querySelector('#sotto-capture-popup[open]')")
        let reopened = panel?.isVisible == true && reopenedDialog as? Bool == true
        hidePanel()
        orbView.mouseDown(with: down)
        orbView.mouseUp(with: up)
        let didNotFlash = panel?.isVisible == false
        orbView.mouseDown(with: doubleDown)
        orbView.mouseUp(with: doubleUp)
        try? await Task.sleep(for: .seconds(NSEvent.doubleClickInterval + 0.2))
        let openedHome = NSApp.windows.contains {
            $0.title == "Sotto" && $0.isVisible && ($0.contentView as? WKWebView)?.url?.fragment == "overview"
        }
        let doubleClicked = didNotFlash && openedHome && panel?.isVisible == false
        return (visibleOnDesktop && moved && hidden && shownAgain && clicked && opensOnlyQuickPanel &&
                buttonClosedPanel && reopened && doubleClicked,
                "non-key orb visible=\(visibleOnDesktop) drag moves only=\(moved) " +
                "menu toggle hides=\(hidden) shows=\(shownAgain) click opens=\(clicked) " +
                "single click only opens quick panel=\(opensOnlyQuickPanel) " +
                "close button hides=\(buttonClosedPanel) reopens with content=\(reopened) " +
                "double click only opens home=\(doubleClicked)")
    }

    private func testOrbEvent(_ type: NSEvent.EventType, at point: NSPoint, clicks: Int = 1) -> NSEvent? {
        guard let orb else { return nil }
        return NSEvent.mouseEvent(with: type, location: point, modifierFlags: [],
                                  timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: orb.windowNumber,
                                  context: nil, eventNumber: 0, clickCount: clicks, pressure: 1)
    }

    private func sendTestHotKey(systemEvent: Bool) -> Bool {
        if systemEvent {
            guard let press = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(kVK_Space), keyDown: true),
                  let release = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(kVK_Space), keyDown: false)
            else { return false }
            press.flags = [.maskAlternate, .maskShift]
            release.flags = press.flags
            press.post(tap: .cghidEventTap)
            release.post(tap: .cghidEventTap)
            return true
        }
        var event: EventRef?
        guard CreateEvent(nil, OSType(kEventClassKeyboard), UInt32(kEventHotKeyPressed),
                          GetCurrentEventTime(), 0, &event) == noErr, let event else { return false }
        defer { ReleaseEvent(event) }
        var identifier = hotKeyID
        guard SetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
                                MemoryLayout<EventHotKeyID>.size, &identifier) == noErr else { return false }
        return SendEventToEventTarget(event, GetApplicationEventTarget()) == noErr
    }

    private func sendTestKey(keyCode: UInt16, characters: String) {
        guard let panel,
              let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [],
                                           timestamp: ProcessInfo.processInfo.systemUptime,
                                           windowNumber: panel.windowNumber, context: nil, characters: characters,
                                           charactersIgnoringModifiers: characters, isARepeat: false,
                                           keyCode: keyCode) else { return }
        NSApp.postEvent(event, atStart: true)
    }

    private func finishSmoke(_ passed: Bool, _ detail: String) {
        print(detail)
        fflush(stdout)
        preview.stop()
        exit(passed ? EXIT_SUCCESS : EXIT_FAILURE)
    }
}

@main
struct QuickAI {
    static func main() {
        let app = NSApplication.shared
        let controller = QuickAIApplication()
        app.setActivationPolicy(.accessory)
        app.delegate = controller
        app.run()
    }
}
