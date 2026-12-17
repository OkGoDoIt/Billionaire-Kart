import AppKit
import WebKit
import Network

/// The game in its window: a web view that runs the game from the app, a plain night-blue cover until the first page is
/// there, and what the bridge offers on a Mac (docs/native-apps.md, "Mac App Store"). The behavior is the desktop app's
/// (apps/desktop/main.js); the shared parts are the iPhone app's.
final class GameViewController: NSViewController, WKNavigationDelegate, WKUIDelegate {
    static let night = NSColor(srgbRed: 0x0b / 255.0, green: 0x10 / 255.0, blue: 0x26 / 255.0, alpha: 1)

    private let config = ShellConfig.load()
    private let store = SaveStore()
    private let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    private lazy var bridge = BridgeHost(isAllowedOrigin: { [config] in config.isAllowed(origin: $0) })
    /// The shipped copy of the game.
    private lazy var gameRoot: URL = {
        #if DEBUG
        if let d = config.gameDir { return URL(fileURLWithPath: d, isDirectory: true) }
        #endif
        return Bundle.main.resourceURL!.appendingPathComponent("Game", isDirectory: true)
    }()
    private lazy var versions = GameVersions(shipped: gameRoot, dir: support.appendingPathComponent("game", isDirectory: true), origin: config.liveOrigin)
    private lazy var loader = LoadController(config: config, bridge: bridge, versions: versions)
    /// What the game runs on, for its play statistics.
    /// What went wrong outside the page, until it has reached the server.
    private lazy var problems = ProblemLog(folder: support, server: config.liveOrigin, save: store.get(SaveStore.mainKey)?.v,
                                           facts: { [unowned self] in DeviceInfo.facts(os: "macos", form: "desktop", version: self.shellVersion, build: self.versions.running.sha) })
    private var diagnostics: Diagnostics?
    private lazy var device = DeviceInfo(versions: versions, folder: support) { [weak self] in self?.bridge.send(event: "device.changed", data: $0) }
    private lazy var links = LinkRouter(liveOrigin: config.liveOrigin)
    private lazy var control = WindowControl(content: self, file: support.appendingPathComponent("window.json"))
    private var services: Services!
    /// The online room, and the app's own ways to invite friends into it (GameRoom.swift).
    private(set) lazy var rooms = RoomWatch.attach(to: bridge)
    private(set) lazy var invites = Invites.attach(to: bridge)
    /// iCloud, the ways in from outside, and SharePlay.
    private(set) var system: SystemFeatures!
    let menus = MainMenu()

    private var webView: GameWebView!
    private let splash = NSView()
    private let pathMonitor = NWPathMonitor()
    private var started = false
    private lazy var bundledBuild = (try? String(contentsOf: gameRoot.appendingPathComponent("version.txt"), encoding: .utf8))?
        .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    /// The page asked to keep the screen on (a race), and what holds it on.
    private var wantsAwake = false
    private var awake: NSObjectProtocol?
    private var blurredAt: Date?, unseenAt: Date?
    private var sharing: SharePicker?
    /// The question that is up after the game stopped or did not load.
    private var asking: NSWindow?

    private var shellVersion: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0" }
    private var shellBuild: String { Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0" }

    // MARK: view

    override func loadView() {
        view = NSView(frame: NSRect(origin: .zero, size: WindowPlace.first))
        view.wantsLayer = true
        view.layer?.backgroundColor = GameViewController.night.cgColor

        let cfg = WKWebViewConfiguration()
        let files = BundleSchemeHandler(root: gameRoot)
        files.downloaded = { [versions] in versions.running.downloaded ? { versions.downloadedFile($0) } : nil }
        cfg.setURLSchemeHandler(files, forURLScheme: ShellConfig.bundledScheme)
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        cfg.preferences.isElementFullscreenEnabled = false   // the window goes full screen, not the page
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.allowsAirPlayForMediaPlayback = false
        cfg.applicationNameForUserAgent = "BillionaireKart/\(shellVersion) (macos; desktop)"
        bridge.install(in: cfg.userContentController)

        webView = GameWebView(frame: view.bounds, configuration: cfg)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.underPageBackgroundColor = GameViewController.night
        webView.allowsLinkPreview = false
        webView.allowsMagnification = false
        webView.allowsBackForwardNavigationGestures = false
        webView.unregisterDraggedTypes()   // a file dropped on the game does nothing
        #if DEBUG
        webView.isInspectable = true
        #endif
        view.addSubview(webView)

        splash.frame = view.bounds
        splash.autoresizingMask = [.width, .height]
        splash.wantsLayer = true
        splash.layer?.backgroundColor = GameViewController.night.cgColor
        view.addSubview(splash)

        bridge.webView = webView
        bridge.allowedOriginsForScript = config.allowedOrigins
        bridge.shellFields = { [unowned self] in self.shellFields() }
        bridge.isForeground = { NSApp.isActive }
        loader.load = { [weak self] address, changed in
            guard let self, let url = URL(string: address) else { return }
            self.device.loading()
            let go = { [weak self] in _ = self?.webView.load(URLRequest(url: url)) }
            guard changed else { return go() }
            // as in the iPhone app: from another version, nothing WebKit kept of the last page may be used again
            self.webView.configuration.websiteDataStore.removeData(
                ofTypes: [WKWebsiteDataTypeMemoryCache, WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeFetchCache],
                modifiedSince: .distantPast, completionHandler: go)
        }
        loader.onStart = { [weak self] in self?.cover(true) }
        loader.onCommit = { [weak self] in
            self?.cover(false)
            if let self, let asked = self.asking { self.view.window?.endSheet(asked, returnCode: .abort) }   // the page is here after all
        }
        loader.onStopped = { [weak self] in
            self?.askAfterStop(crashed: $0)
            self?.problems.send()   // no page is coming to take them
        }
        loader.onProblem = { [weak self] in self?.problems.note($0, $1) }
        loader.onPageEnded = { [weak self] away in
            guard let self else { return }
            self.problems.pageEnded(away: away, phase: self.loader.phase.rawValue, screen: self.loader.lastScreen)
        }
        problems.onChange = { [weak self] in self?.bridge.scheduleRebuild() }
        problems.state("active")
        problems.wait()
        diagnostics = Diagnostics(log: problems)
        loader.onScreen = { [weak self] in self?.services.screenChanged($0) }
    }

    /// The window, and the game in it.
    func openWindow() {
        control.onMode = { [weak self] in self?.bridge.send(event: "window.changed", data: ["mode": $0]) }
        control.onKey = { [weak self] in self?.focus($0) }
        control.onSeen = { [weak self] in self?.seen($0) }
        registerCommands()
        // a remembered full screen is not visible to the page
        bridge.onHello = { [weak self] in
            guard let self else { return }
            self.bridge.send(event: "window.changed", data: ["mode": self.control.mode])
        }
        let sleep = NSWorkspace.shared.notificationCenter
        for (name, event) in [(NSWorkspace.willSleepNotification, "app.pause"), (NSWorkspace.didWakeNotification, "app.resume")] {
            sleep.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.bridge.send(event: event, data: ["reason": "suspend"]) }
        }
        pathMonitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async { self?.loader.networkChanged(satisfied: path.status == .satisfied, metered: path.isExpensive || path.isConstrained) }
        }
        pathMonitor.start(queue: DispatchQueue.global(qos: .utility))
        control.show()
        view.window?.makeFirstResponder(webView)
        BKLog.say("shell: macos desktop, version \(shellVersion) (\(shellBuild)), bundled build \(bundledBuild.prefix(12)), caps \(bridge.caps.joined(separator: ","))")
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-BKTestLink"), i + 1 < args.count, let url = URL(string: args[i + 1]) {
            receiveLink(url)
            DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in self?.receiveLink(url) }
        }
        #endif
        started = true
        loader.start(reason: "launch")
    }

    func willQuit() {
        problems.state("ended")
        control.save()
        store.flush()
        system.flush()
    }

    private func shellFields() -> [String: Any] {
        [
            "platform": "macos", "os": "macos", "form": "desktop", "store": config.isDebug ? "dev" : "appstore",
            "shellVersion": shellVersion, "shellBuild": shellBuild, "units": Units.chosen ?? NSNull(),
            "liveOrigin": config.liveOrigin, "bundledBuild": bundledBuild, "kept": versions.onKept,
            "launchUrl": loader.launchUrl ?? NSNull(), "save": store.snapshot(), "problems": problems.pending, "trail": problems.lastTrail ?? NSNull(),
        ].merging(invites.shellFields) { mine, _ in mine }
    }

    private func cover(_ on: Bool) {
        if on {
            splash.alphaValue = 1
            splash.isHidden = false
        } else if !splash.isHidden {
            splash.isHidden = true
        }
    }

    // MARK: links, focus, and sleep

    func receiveLink(_ url: URL) {
        // a phone's link: a Mac is no controller, and the page tells a phone how to be one
        if LinkRouter.isPad(url), let page = links.translate(url).flatMap({ URL(string: $0.url) }) { NSWorkspace.shared.open(page); return }
        guard let (link, source) = links.translate(url) else { return BKLog.say("link: ignored \(LinkRouter.describe(url))") }
        BKLog.say("link: \(LinkRouter.describe(url)) (\(source), \(started ? "warm" : "cold"))")
        if started { bridge.send(event: "link.open", data: ["url": link, "source": source]) } else { loader.launchUrl = link }
    }

    /// Another window or app took the keyboard, or gave it back: a race pauses, as in the desktop app.
    private func focus(_ on: Bool) {
        bridge.send(event: on ? "app.resume" : "app.pause", data: ["reason": "blur"])
        guard on else { return blurredAt = Date() }
        if asking == nil { loader.cameToForeground(after: blurredAt.map { Date().timeIntervalSince($0) } ?? 0) }
        blurredAt = nil
        services.refresh()
    }

    private func seen(_ on: Bool) {
        holdAwake()
        problems.state(on ? "active" : "background")
        guard on else {
            unseenAt = Date()
            return loader.wentToBackground()
        }
        if asking == nil { loader.cameToForeground(after: unseenAt.map { Date().timeIntervalSince($0) } ?? 0) }
        unseenAt = nil
    }

    /// The screen stays on while the page asks for it (a race) and somebody can see the game.
    private func holdAwake() {
        let hold = wantsAwake && control.seen
        if hold, awake == nil {
            awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleDisplaySleepDisabled], reason: "A race is on")
        } else if !hold, let a = awake {
            ProcessInfo.processInfo.endActivity(a)
            awake = nil
        }
    }

    /// The page kept crashing, or never came, and nothing loads it any more: the desktop app's own question.
    private func askAfterStop(crashed: Bool) {
        guard asking == nil, let window = view.window else { return }
        let alert = NSAlert()
        alert.messageText = crashed ? "The game stopped." : "The game didn't load."
        asking = alert.window
        alert.addButton(withTitle: "Try again")
        alert.addButton(withTitle: "Quit")
        alert.beginSheetModal(for: window) { [weak self] answer in
            self?.asking = nil
            if answer == .alertSecondButtonReturn { NSApp.terminate(nil) } else if answer == .alertFirstButtonReturn { self?.loader.reloadAfterStop() }
        }
    }

    // MARK: commands

    private func registerCommands() {
        bridge.addCaps(["store", "links", "openExternal", "quit", "window", "menubar", "keepAwake", "share", "saveImage", "deviceInfo", "problems"])
        #if DEBUG
        let fakeGameCenter = config.fakeGameCenter
        DebugTools.attach(to: bridge, window: control.window) { [weak self] on in
            self?.loader.networkChanged(satisfied: on, metered: false)
            self?.device.pretend(online: on)
        }
        #else
        let fakeGameCenter = false
        #endif
        let open: (URL) -> Void = { [weak self] url in
            NSApp.activate()
            self?.receiveLink(url)
        }
        services = Services.attach(to: bridge, host: self, fake: fakeGameCenter, rooms: rooms, invites: invites, open: open)
        system = SystemFeatures(bridge: bridge, config: config, device: device, problems: problems, rooms: rooms, invites: invites, icon: gameRoot.appendingPathComponent("assets/icons/icon-180.png"), open: open)

        bridge.onNotice("store.set", cap: "store", maxBytes: GameViewController.storeSetMaxBytes + 4096) { [weak self] a in self?.storeSet(a) }
        bridge.onNotice("app.quit", cap: "quit") { _ in NSApp.terminate(nil) }
        bridge.onRequest("window.get", cap: "window") { [weak self] _, reply in reply(.success(["mode": self?.control.mode ?? "windowed"])) }
        bridge.onNotice("window.setMode", cap: "window") { [weak self] a in
            if let mode = a.string("mode", max: 20) { self?.control.setMode(mode) }
        }
        bridge.onNotice("menubar.state", cap: "menubar") { [weak self] a in self?.menus.update(a) }
        menus.choose = { [weak self] in self?.bridge.send(event: "menubar.choose", data: ["id": $0]) }
        bridge.onNotice("screen.keepAwake", cap: "keepAwake") { [weak self] a in
            guard let self, let on = a.bool("on") else { return }
            self.wantsAwake = on
            self.holdAwake()
        }
        problems.listen(on: bridge)
        bridge.onRequest("device.info", cap: "deviceInfo") { [weak self] a, reply in
            guard a.isEmpty else { return reply(.failure(.invalid("device.info"))) }
            guard let self else { return }
            self.device.answer(screen: self.view.window?.screen) { reply(.success($0)) }
        }
        bridge.onRequest("app.openExternal", cap: "openExternal", sideEffect: true) { a, reply in
            guard let s = a.string("url", max: 4000), let url = URL(string: s), url.scheme?.lowercased() == "https" else {
                return reply(.failure(.invalid("url")))
            }
            reply(NSWorkspace.shared.open(url) ? .success([:]) : .failure(BridgeHost.Failure(code: "failed", message: "open")))
        }
        // one at a time (below), and only the player closes it: no gap
        bridge.onRequest("share.open", cap: "share", maxBytes: Pictures.maxBytes + 4096, sideEffect: true, gap: 0) { [weak self] a, reply in
            self?.share(a, reply: reply)
        }
        bridge.onRequest("media.saveImage", cap: "saveImage", maxBytes: Pictures.maxBytes + 4096, sideEffect: true) { a, reply in
            guard let picture = Pictures.decode(a) else { return reply(.failure(.invalid("image"))) }
            do {
                let url = try Pictures.save(picture.data, name: picture.name)
                BKLog.say("picture: saved \(url.lastPathComponent)")
                reply(.success(["result": "saved"]))
            } catch {
                BKLog.say("picture: not saved (\((error as NSError).code))")
                reply(.failure(BridgeHost.Failure(code: "failed", message: "downloads")))
            }
        }
    }

    /// 2.5 MiB of the page's characters in UTF-8 bytes at worst, as in the iPhone app.
    private static let storeSetMaxBytes = 3 * 2_621_440

    private func storeSet(_ a: [String: Any]) {
        guard let key = a.string("key", max: 200), let value = a.string("value", max: GameViewController.storeSetMaxBytes),
              let at = a.number("at"), let base = a.number("base"), at > 0, at < 9.0e15, base >= 0, base < 9.0e15,
              at == at.rounded(), base == base.rounded() else {
            return BKLog.say("store.set: invalid arguments, dropped")
        }
        switch store.set(key: key, value: value, at: Int64(at), base: Int64(base)) {
        case .written:
            bridge.scheduleRebuild()
        case .conflict(let mine):
            bridge.send(event: "store.changed", data: ["key": key, "value": mine.v, "at": mine.at, "source": "conflict"])
        case let refused:
            BKLog.say("store.set: dropped \(key) (\(refused))")
        }
    }

    private func share(_ a: [String: Any], reply: @escaping BridgeHost.Reply) {
        guard sharing == nil else { return reply(.failure(BridgeHost.Failure(code: "unavailable", message: "busy"))) }
        var text = a.string("text", max: 4000).flatMap { $0.isEmpty ? nil : $0 }, link: URL?, picture: Any?, icon: NSImage?
        let title = a.string("title", max: 400) ?? "Billionaire Kart"
        if let u = a.string("url", max: 4000) {
            guard let url = URL(string: u), url.scheme?.lowercased() == "https" else { return reply(.failure(.invalid("url"))) }
            link = url
        }
        if let img = a.object("image") {
            guard let p = Pictures.decode(img), let file = try? SharePicker.file(p.data, name: p.name) else { return reply(.failure(.invalid("image"))) }
            icon = NSImage(data: p.data)
            picture = NSPreviewRepresentingActivityItem(item: file as NSURL, title: text ?? title, image: icon, icon: icon)
            // the link goes in the words: beside a picture, the menu's heading would only count the two
            text = [text, link?.absoluteString].compactMap { $0 }.joined(separator: " ")
        }
        var items = [picture, text].compactMap { $0 }
        if picture == nil, let link {
            // with a title and an icon of its own, or the system asks the website for them
            items.append(NSPreviewRepresentingActivityItem(item: link as NSURL, title: title, image: nil,
                                                           icon: NSImage(contentsOf: gameRoot.appendingPathComponent("assets/icons/icon-180.png"))))
        }
        guard !items.isEmpty else { return reply(.failure(.invalid("nothing to share"))) }
        // the button that was pressed; the web view counts from the top, as the page does
        var rect = CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 1, height: 1)
        if let r = a.object("anchor"), let x = r.number("x"), let y = r.number("y"), let w = r.number("w"), let h = r.number("h") {
            rect = CGRect(x: x, y: y, width: max(1, w), height: max(1, h))
        }
        sharing = SharePicker(items: items) { [weak self] result in
            self?.sharing = nil
            reply(.success(["result": result]))
        }
        sharing?.show(at: rect, of: webView)
    }

    // MARK: navigation

    /// The web view shows the game and nothing else. Any web page opens in the player's browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if let url, let origin = ShellConfig.origin(of: url), config.isAllowed(origin: origin), action.targetFrame != nil, !action.shouldPerformDownload {
            return decisionHandler(.allow)
        }
        decisionHandler(.cancel)
        if let url, action.targetFrame?.isMainFrame != false { openOutside(url) }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { openOutside(url) }
        return nil
    }

    private func openOutside(_ url: URL) {
        guard url.scheme?.lowercased() == "https", NSApp.isActive else { return BKLog.say("nav: dropped a \(url.scheme ?? "?"): navigation") }
        BKLog.say("nav: opening \(url.host ?? "") in the system browser")
        NSWorkspace.shared.open(url)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        bridge.pageChanged()
        device.pageChanged()
        menus.update(nil)
        wantsAwake = false   // what a page asked for goes with it
        holdAwake()
        loader.didCommit()
    }

    #if DEBUG
    /// `-BKScript <file>`, as in the iPhone app.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let path = config.scriptPath else { return }
        guard let js = try? String(contentsOfFile: path, encoding: .utf8) else { return BKLog.say("script: cannot read \(path)") }
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let v): BKLog.say("script: result \(String(describing: v).prefix(4000))")
            case .failure(let e): BKLog.say("script: error \(e.localizedDescription.prefix(1000))")
            }
        }
    }
    #endif

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        loader.didFailProvisional(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        wantsAwake = false
        holdAwake()
        menus.update(nil)
        if control.seen { device.webProcessEnded() }
        loader.webContentCrashed()
    }

    // MARK: permissions: the game asks for none on a Mac (a room code is typed)

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }
}

/// The system's share menu at the button that was pressed. Choosing where to share answers the page: what the player does
/// in Messages or Mail after that is their own affair.
private final class SharePicker: NSObject, NSSharingServicePickerDelegate {
    private let picker: NSSharingServicePicker
    private let done: (String) -> Void

    init(items: [Any], done: @escaping (String) -> Void) {
        picker = NSSharingServicePicker(items: items)
        self.done = done
        super.init()
        picker.delegate = self
    }

    func show(at rect: CGRect, of view: NSView) { picker.show(relativeTo: rect, of: view, preferredEdge: .minY) }

    func sharingServicePicker(_ picker: NSSharingServicePicker, didChoose service: NSSharingService?) {
        done(service == nil ? "cancelled" : "shared")
    }

    /// A shared picture is a file, so that it arrives with its name. The last one is thrown away.
    static func file(_ data: Data, name: String) throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("share", isDirectory: true)
        try? FileManager.default.removeItem(at: folder)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(name)
        try data.write(to: url)
        return url
    }
}
