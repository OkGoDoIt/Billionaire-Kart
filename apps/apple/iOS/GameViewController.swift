import UIKit
import WebKit
import Network
import Photos
import LinkPresentation
import AVFoundation

/// The one screen: a full-screen WKWebView running the game, a native splash until the first page commits, and the
/// phone capabilities of the bridge (architecture 3.6.1-3.6.9, 10.1).
final class GameViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    static let night = UIColor(red: 0x0b / 255.0, green: 0x10 / 255.0, blue: 0x26 / 255.0, alpha: 1)

    let config = ShellConfig.load()
    let store = SaveStore()
    private(set) lazy var bridge = BridgeHost(isAllowedOrigin: { [config] in config.isAllowed(origin: $0) })
    /// The shipped copy of the game.
    private lazy var gameRoot: URL = {
        #if DEBUG
        if let d = config.gameDir { return URL(fileURLWithPath: d, isDirectory: true) }
        #endif
        return Bundle.main.url(forResource: "Game", withExtension: nil) ?? Bundle.main.bundleURL.appendingPathComponent("Game")
    }()
    /// Made on first use: a link that opens the app arrives before the view does.
    private(set) lazy var versions = GameVersions(
        shipped: gameRoot,
        dir: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("game", isDirectory: true),
        origin: config.liveOrigin)
    private(set) lazy var loader = LoadController(config: config, bridge: bridge, versions: versions)
    /// What the game runs on, for its play statistics.
    private lazy var device = DeviceInfo(
        versions: versions, folder: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0],
        send: { [weak self] in self?.bridge.send(event: "device.changed", data: $0) })
    private lazy var settings: DiagnosticSettings? = {
        #if STORE_EDITION
        return DiagnosticSettings(save: store.get(SaveStore.mainKey)?.v)
        #else
        return nil
        #endif
    }()
    /// What went wrong outside the page, until it has reached the server.
    private lazy var problems = ProblemLog(folder: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0], server: config.liveOrigin, save: settings?.choice == nil ? store.get(SaveStore.mainKey)?.v : nil,
                                           allowed: { [settings] in settings?.allowed ?? true },
                                           facts: { [unowned self] in DeviceInfo.facts(os: self.os, form: self.form, version: self.shellVersion, build: self.versions.commit) })
    private var diagnostics: Diagnostics?
    private lazy var links = LinkRouter(liveOrigin: config.liveOrigin)
    /// The player's own music, read before the first page is there.
    private lazy var audio: AudioWatch = {
        #if DEBUG
        if config.otherAudio { return AudioWatch(read: { true }) }
        #endif
        return AudioWatch()
    }()
    /// Device haptics (nil where the hardware has none) and controllers (3.6.10, 3.6.11).
    private var haptics: Haptics?
    private var pads: Pads!
    private var padLights: PadLights!
    /// Play on TV (3.6.14); nil where the system has no external display scenes.
    private var display: ExternalDisplay?
    /// Game Center (3.6.12).
    private var services: Services!
    /// The online room, and the app's own ways to invite friends into it (GameRoom.swift).
    private(set) lazy var rooms = RoomWatch.attach(to: bridge)
    private(set) lazy var invites = Invites.attach(to: bridge)

    /// iCloud, the ways in from outside, and SharePlay.
    private var system: SystemFeatures!

    private let qrPhoto = QRPhoto()
    private var preparingVideo: Task<Void, Never>?
    private var webView: WKWebView!
    private let splash = UIView()
    private let pathMonitor = NWPathMonitor()
    private var started = false
    private var bundledBuild = ""
    /// The player cookie an earlier build of the app, which loaded the site, was given (BKShell.player).
    private var player: String?
    private var racing = false
    private var orientationLocked = false
    private var keepAwake = false
    #if DEBUG
    private var allowAnyNavigation = false
    #endif

    private var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }
    private var os: String { isPad ? "ipados" : "ios" }
    private var form: String { isPad ? "tablet" : "phone" }
    private var shellVersion: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0" }
    private var shellBuild: String { Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0" }

    // MARK: view

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = GameViewController.night
        bundledBuild = (try? String(contentsOf: gameRoot.appendingPathComponent("version.txt"), encoding: .utf8))?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

        precondition(!WKWebView.handlesURLScheme(ShellConfig.bundledScheme))
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        let files = BundleSchemeHandler(root: gameRoot)
        files.downloaded = { [versions] in versions.running.downloaded ? { versions.downloadedFile($0) } : nil }
        cfg.setURLSchemeHandler(files, forURLScheme: ShellConfig.bundledScheme)
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        cfg.dataDetectorTypes = []
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.allowsInlineMediaPlayback = true
        // Appended to WebKit's own user agent; "Mobile/15E148" is WebKit's default application name, kept so the page
        // still reads as a phone or tablet browser.
        cfg.applicationNameForUserAgent = "Mobile/15E148 BillionaireKart/\(shellVersion) (\(os); \(form))"
        bridge.install(in: cfg.userContentController)

        webView = WKWebView(frame: view.bounds, configuration: cfg)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = GameViewController.night
        webView.underPageBackgroundColor = GameViewController.night
        webView.scrollView.backgroundColor = GameViewController.night
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsLinkPreview = false
        webView.allowsBackForwardNavigationGestures = false
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        view.addSubview(webView)

        splash.frame = view.bounds
        splash.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        splash.backgroundColor = GameViewController.night
        view.addSubview(splash)

        bridge.webView = webView
        bridge.allowedOriginsForScript = config.allowedOrigins
        bridge.shellFields = { [unowned self] in self.shellFields() }
        bridge.isForeground = { UIApplication.shared.applicationState == .active }
        bridge.onHello = { [weak self] in
            guard let self else { return }
            // The user script can predate a Settings change during navigation. Confirm for each new page.
            if let settings = self.settings {
                settings.refresh()
                self.bridge.send(event: "statistics.changed", data: ["initial": true, "on": settings.choice as Any? ?? NSNull()])
            }
            self.windowInsets(newPage: true)
        }
        loader.load = { [weak self] address, changed in
            guard let self, let url = URL(string: address) else { return }
            self.device.loading()
            let go = { [weak self] in _ = self?.webView.load(URLRequest(url: url)) }
            guard changed else { return go() }
            // WebKit hands a new page the scripts the one before it had preloaded, whatever their headers say: without
            // this, one version that cannot start would take the next ones down with it. Caches only, never the storage.
            self.webView.configuration.websiteDataStore.removeData(
                ofTypes: [WKWebsiteDataTypeMemoryCache, WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeFetchCache],
                modifiedSince: .distantPast, completionHandler: go)
        }
        loader.onStart = { [weak self] in
            self?.problems.frames.reset()
            self?.showSplash(true)
        }
        loader.onStopped = { [weak self] _ in
            self?.showStopped()
            self?.problems.send()   // no page is coming to take them
        }
        loader.onProblem = { [weak self] in self?.problems.note($0, $1) }
        loader.onPageEnded = { [weak self] away in
            guard let self else { return }
            self.qrPhoto.cancel()
            self.problems.pageEnded(away: away, phase: self.loader.phase.rawValue, screen: self.loader.lastScreen)
        }
        problems.onChange = { [weak self] in self?.bridge.scheduleRebuild() }
        problems.state("active")
        problems.wait()
        diagnostics = Diagnostics(log: problems)
        loader.onCommit = { [weak self] in self?.showSplash(false) }
        loader.onLanguageChange = { UIMenuSystem.main.setNeedsRebuild() }
        registerCommands()
        display = ExternalDisplay.attach(to: bridge, host: self, webView: webView, gameRoot: gameRoot)
        display?.onChange = { [weak self] in self?.displayMoved() }
        services.overlaysAllowed = { [weak self] in self?.onTV != true }
        loader.onScreen = { [weak self] screen in
            if screen != "onlineJoin" || self?.loader.scanning == true { self?.qrPhoto.cancel() }
            self?.services.screenChanged(screen)
            self?.display?.screenChanged(screen)
        }
        if #available(iOS 26.0, *) { setNeedsUpdateProperties() }
        #if DEBUG
        if config.showTVScreen { display?.showRemoteForDebug() }
        #endif
        BKLog.say("shell: \(os) \(form), version \(shellVersion) (\(shellBuild)), bundled build \(bundledBuild.prefix(12)), caps \(bridge.caps.joined(separator: ","))")

        pathMonitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async {
                guard let self else { return }
                self.services.offline = path.status == .unsatisfied
                self.loader.networkChanged(satisfied: path.status == .satisfied, metered: path.isExpensive || path.isConstrained)
            }
        }
        pathMonitor.start(queue: DispatchQueue.global(qos: .utility))
        start()
    }

    /// The game is on the device: nothing is waited for.
    private func start() {
        started = true
        #if DEBUG
        if config.selfTest == "foreign-origin" { return runForeignOriginTest() }
        // -BKTestLink <url>: the same path a link from the system takes, cold now and warm 5 s later (the
        // Simulator asks before it opens a custom-scheme URL, which a headless test cannot answer).
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-BKTestLink"), i + 1 < args.count, let url = URL(string: args[i + 1]) {
            receiveLink(url, warm: false)
            DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in self?.receiveLink(url, warm: true) }
        }
        if config.selfTest == "late-fade" { runLateFadeTest() }
        if config.selfTest == "menu" {
            Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in MainActor.assumeIsolated { BKLog.say("selftest: menu: \(MenuBar.shared.describe())") } }
        }
        #endif
        loader.start(reason: "launch")
        // read beside the page's start, which takes longer; only an install that is older than the updates has one
        webView.configuration.websiteDataStore.httpCookieStore.getAllCookies { [weak self] cookies in
            guard let self else { return }
            let host = URL(string: self.config.liveOrigin)?.host
            guard let old = cookies.first(where: { $0.name == "bk_player" && $0.domain == host })?.value else { return }
            self.player = old
            self.bridge.rebuildScripts()
        }
    }

    /// Shown on the splash when nothing loads by itself any more (repeated crashes, or a page that never came): the words and the button of the
    /// game's own boot failure (index.html .boot-fail).
    private var stoppedView: UIView?

    private func showStopped() {
        stoppedView?.removeFromSuperview()
        GameFonts.register(from: gameRoot.appendingPathComponent("assets/fonts"))
        let line = UILabel()
        line.text = bkText("The game didn't load.")
        line.font = GameFonts.body(22)
        line.textColor = .white
        line.textAlignment = .center
        line.numberOfLines = 0
        line.accessibilityTraits = .header
        let button = UIButton(type: .custom)
        button.setTitle(bkText("Try again"), for: .normal)
        button.titleLabel?.font = GameFonts.display(26)
        button.setTitleColor(PlayingOnTVView.ink, for: .normal)
        button.backgroundColor = UIColor(red: 0x2e / 255.0, green: 0xe6 / 255.0, blue: 0xa6 / 255.0, alpha: 1)
        button.layer.borderWidth = 4
        button.layer.borderColor = PlayingOnTVView.ink.cgColor
        button.layer.cornerRadius = 30
        button.contentEdgeInsets = UIEdgeInsets(top: 13, left: 40, bottom: 9, right: 40)   // Luckiest Guy sits high
        button.addAction(UIAction { [weak self] _ in self?.loader.reloadAfterStop() }, for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [line, button])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 20
        stack.translatesAutoresizingMaskIntoConstraints = false
        splash.addSubview(stack)
        view.bringSubviewToFront(splash)   // above the Play on TV screen, if the game was on the TV
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: splash.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: splash.centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: splash.safeAreaLayoutGuide.leadingAnchor, constant: 24),
            button.heightAnchor.constraint(greaterThanOrEqualToConstant: 60),
        ])
        stoppedView = stack
        #if DEBUG
        // -BKSelfTest reload-tap: press Reload from native code after 8 s (no finger in the Simulator).
        if config.selfTest == "reload-tap" {
            DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak button] in
                BKLog.say("selftest: pressing Reload")
                button?.sendActions(for: .touchUpInside)
            }
        }
        #endif
    }

    /// The splash is meant to be up. A fade that was still running when it came up again must not hide it.
    private var splashUp = true

    private func showSplash(_ on: Bool) {
        splashUp = on
        stoppedView?.removeFromSuperview()
        stoppedView = nil
        if on {
            splash.layer.removeAllAnimations()
            splash.alpha = 1
            splash.isHidden = false
        } else if !splash.isHidden {
            UIView.animate(withDuration: 0.15, animations: { self.splash.alpha = 0 }) { _ in
                if self.splashUp { BKLog.say("splash: up again before its fade ended, staying") } else { self.splash.isHidden = true }
            }
        }
    }

    private func shellFields() -> [String: Any] {
        [
            "platform": "ios", "os": os, "form": form, "store": config.isDebug ? "dev" : "appstore",
            "shellVersion": shellVersion, "shellBuild": shellBuild, "units": Units.chosen ?? NSNull(),
            "liveOrigin": config.liveOrigin, "player": player ?? NSNull(),
            "bundledBuild": bundledBuild, "kept": versions.onKept, "launchUrl": loader.launchUrl ?? NSNull(), "save": store.snapshot(), "otherAudio": audio.others, "problems": problems.pending, "trail": problems.lastTrail ?? NSNull(),
        ].merging(invites.shellFields) { mine, _ in mine }
    }

    // MARK: links and lifecycle (from SceneDelegate)

    func receiveLink(_ url: URL, warm: Bool) {
        guard let (link, source) = links.translate(url) else {
            BKLog.say("link: ignored \(LinkRouter.describe(url))")
            return
        }
        BKLog.say("link: \(LinkRouter.describe(url)) (\(source), \(warm ? "warm" : "cold"))")
        guard warm && started else {
            if GameLanguage.use(LinkRouter.entryLanguage(link)) { UIMenuSystem.main.setNeedsRebuild() }
            loader.launchUrl = link
            return
        }
        BKLog.say("link: link.open queued for the page")
        bridge.send(event: "link.open", data: ["url": link, "source": source])
    }

    /// An entry of the icon's menu: its type is the link.
    func receive(_ item: UIApplicationShortcutItem, warm: Bool) {
        if let url = URL(string: item.type) { receiveLink(url, warm: warm) }
    }

    /// The icon's menu: two entries of Info.plist, and the two most pressing of what can be gone on with. The system shows four.
    private func showWays(_ ways: [WayIn]) {
        BKLog.say("icon menu: \(ways.map(\.id).joined(separator: ", "))")
        UIApplication.shared.shortcutItems = ways.prefix(2).map {
            UIApplicationShortcutItem(type: $0.url.absoluteString, localizedTitle: $0.title, localizedSubtitle: $0.detail, icon: UIApplicationShortcutIcon(systemImageName: $0.symbol))
        }
    }

    @objc func showAbout(_ sender: UICommand) {
        guard presentedViewController == nil else { return }
        let about = UIAlertController(title: "Billionaire Kart", message: bkText("Version {version} (Build {build})", ["version": shellVersion, "build": shellBuild]), preferredStyle: .alert)
        about.addAction(UIAlertAction(title: bkText("Visit Homepage"), style: .default) { _ in
            if let url = URL(string: ShellConfig.releaseLiveOrigin + "/") { UIApplication.shared.open(url) }
        })
        about.addAction(UIAlertAction(title: bkText("Done"), style: .cancel))
        present(about, animated: true)
    }

    @objc func menuChosen(_ sender: UICommand) { MenuBar.shared.chosen(sender) }

    override func validate(_ command: UICommand) {
        super.validate(command)
        if command.action == #selector(menuChosen(_:)) { MenuBar.shared.validate(command, busy: presentedViewController != nil) }
    }

    func lifecycle(pause: Bool, reason: String) {
        if pause { display?.cancelInput() } else if reason == "inactive" { display?.becameActive() }
        if !pause { settings?.refresh() }
        if pause { audio.rest() } else { audio.look() }
        problems.state(reason == "background" && pause ? "background" : pause || reason == "background" ? "inactive" : "active")
        // Apply any Screen Time changes before the page resumes a room.
        if !pause && reason == "inactive" { services.refresh() }
        bridge.send(event: pause ? "app.pause" : "app.resume", data: ["reason": reason])
        if pause {
            haptics?.stop(reason: reason)
            pads.stopAll(reason: reason)
            if reason == "background" {
                haptics?.background()
                pads.background()
            }
        }
        if pause && reason == "background" {
            UIApplication.shared.isIdleTimerDisabled = false
            finishBackgroundWrites()
            system.flush()
            loader.wentToBackground()
        }
        if !pause && reason == "inactive" {
            UIApplication.shared.isIdleTimerDisabled = keepAwake
            webView?.becomeFirstResponder()
        }
    }

    /// Give queued writes time to finish without holding UIKit inside sceneDidEnterBackground.
    /// Each trip away owns its own assertion. Expiry and completion both arrive on main.
    private func finishBackgroundWrites() {
        let app = UIApplication.shared
        var task = UIBackgroundTaskIdentifier.invalid
        func finish() {
            guard task != .invalid else { return }
            let id = task
            task = .invalid
            app.endBackgroundTask(id)
        }
        task = app.beginBackgroundTask(withName: "Save progress", expirationHandler: finish)
        guard task != .invalid else {
            // No extra time. Keep the original durability guarantee for player progress.
            store.flush()
            return
        }
        let group = DispatchGroup()
        store.finishWrites(in: group)
        problems.finishWrites(in: group)
        group.notify(queue: .main, execute: finish)
    }

    func cameToForeground(after away: TimeInterval) {
        loader.cameToForeground(after: away)
    }

    // MARK: commands

    private func registerCommands() {
        var caps = ["store", "links", "openExternal", "share", "shareVideo", "saveImage", "orientation", "chrome", "keepAwake", "motionGranted", "deviceInfo", "screenshots", "audioMix", "problems"]
        if !isPad { caps.append("orientation.lock") }
        bridge.addCaps(caps)
        #if DEBUG
        haptics = Haptics.attach(to: bridge, logOnly: config.logHaptics)
        pads = Pads.attach(to: bridge, pretend: config.pretendPad)
        let fakeGameCenter = config.fakeGameCenter
        #else
        haptics = Haptics.attach(to: bridge, logOnly: false)
        pads = Pads.attach(to: bridge, pretend: nil)
        let fakeGameCenter = false
        #endif
        padLights = PadLights.attach(to: bridge)
        let open: (URL) -> Void = { [weak self] url in
            guard let self else { return }
            self.receiveLink(url, warm: self.started)
        }
        services = Services.attach(to: bridge, host: self, fake: fakeGameCenter, rooms: rooms, invites: invites, open: open)
        system = SystemFeatures(bridge: bridge, config: config, device: device, problems: problems, rooms: rooms, invites: invites, icon: gameIcon, open: open)
        system.onWays = { [weak self] in self?.showWays($0) }
        system.sharePlay.attach(to: self)
        RoomCall.shared.attach(rooms: rooms, server: config.liveOrigin) { [store] in store.playerToken }
        if isPad { MenuBar.shared.attach(to: bridge) }

        // The page allows a store.set of 2.5 MiB counted in characters; here sizes are UTF-8 bytes, up to 3 per character.
        bridge.onNotice("store.set", cap: "store", maxBytes: GameViewController.storeSetMaxBytes + 4096) { [weak self] a in self?.storeSet(a) }

        audio.onChange = { [weak self] on in
            self?.bridge.send(event: "audio.otherPlaying", data: ["on": on])
            self?.bridge.scheduleRebuild()
        }
        audio.onUnplugged = { [weak self] in
            BKLog.say("audio: headphones gone")
            self?.bridge.send(event: "app.pause", data: ["reason": "headphones"])
        }
        // only the fact: iOS does not hand over the picture, and the app does not look for it
        NotificationCenter.default.addObserver(forName: UIApplication.userDidTakeScreenshotNotification, object: nil, queue: .main) { [weak self] _ in
            self?.bridge.screenshot()
        }
        if let settings {
            bridge.addCaps(["statistics"])
            if !settings.allowed { device.forgetExit() }
            settings.changed = { [weak self] on in
                guard let self else { return }
                self.problems.share(on)
                if !on { self.device.forgetExit() }
                self.bridge.send(event: "statistics.changed", data: ["on": on])
            }
            bridge.onNotice("statistics.set", cap: "statistics") { args in
                guard let on = args.bool("on"), let migrate = args.bool("migrate") else { return }
                settings.set(on, migrating: migrate)
            }
        }
        problems.listen(on: bridge)
        bridge.onRequest("device.info", cap: "deviceInfo") { [weak self] a, reply in
            guard a.isEmpty else { return reply(.failure(.invalid("device.info"))) }
            guard let self else { return }
            guard self.problems.sharing, self.settings?.allowed != false else { return reply(.success([:])) }
            self.device.answer(screen: self.webView.window?.screen) { reply(.success($0)) }
        }
        loader.registerCameraAccess()
        qrPhoto.register(on: loader) { [weak self] picker in
            guard let self, self.presentedViewController == nil,
                  self.viewIfLoaded?.window?.windowScene?.activationState == .foregroundActive else { return false }
            // UIKit can defer presentation. Checking presentingViewController immediately
            // would detach the delegate and leave a sheet that can't be closed.
            self.present(picker, animated: true) { [weak self, weak picker] in
                guard let picker, !picker.isBeingDismissed else { return }
                // The player may have left the keypad while the sheet was coming up.
                guard picker.delegate != nil else { return picker.dismiss(animated: true) }
                picker.presentationController?.delegate = self?.qrPhoto
            }
            return true
        }
        bridge.onRequest("app.openExternal", cap: "openExternal", sideEffect: true) { a, reply in
            guard let s = a.string("url", max: 4000), let url = URL(string: s), url.scheme?.lowercased() == "https" else {
                return reply(.failure(.invalid("url")))
            }
            UIApplication.shared.open(url) { ok in
                reply(ok ? .success([:]) : .failure(BridgeHost.Failure(code: "failed", message: "open")))
            }
        }
        // one at a time (below), and only the player closes it: no gap
        bridge.onRequest("share.open", cap: "share", maxBytes: 4 * 1024 * 1024 + 4096, sideEffect: true, gap: 0) { [weak self] a, reply in
            self?.share(a, reply: reply)
        }
        bridge.onPageChanged { [weak self] in self?.preparingVideo?.cancel() }
        bridge.onRequest("share.video", cap: "shareVideo", maxBytes: SharedVideo.maxBytes + 4096, sideEffect: true, gap: 0) { [weak self] a, reply in
            self?.shareVideo(a, reply: reply)
        }
        bridge.onRequest("media.saveImage", cap: "saveImage", maxBytes: 4 * 1024 * 1024 + 4096, sideEffect: true) { [weak self] a, reply in
            self?.saveImage(a, reply: reply)
        }
        bridge.onNotice("screen.orientation", cap: "orientation") { [weak self] a in
            guard let lock = a.string("lock", max: 20), lock == "landscape" || lock == "any" else { return }
            self?.setOrientation(locked: lock == "landscape", upright: a.bool("upright") == true)
        }
        bridge.onNotice("screen.chrome", cap: "chrome") { [weak self] a in
            guard let self, let r = a.bool("racing"), r != self.racing else { return }
            self.racing = r
            BKLog.say("chrome: \(r ? "racing (home indicator hidden, edges deferred)" : "menus")")
            self.setNeedsUpdateOfHomeIndicatorAutoHidden()
            self.setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
        }
        bridge.onNotice("screen.keepAwake", cap: "keepAwake") { [weak self] a in
            guard let self, let on = a.bool("on") else { return }
            self.keepAwake = on
            UIApplication.shared.isIdleTimerDisabled = on
            BKLog.say("keepAwake: idle timer \(on ? "disabled" : "enabled")")
        }
        #if DEBUG
        // Debug builds only, never announced: lets the shell's own test pages write to the log.
        // debug.network {on}: the network went away or came back (the Simulator has only the Mac's own).
        bridge.onNotice("debug.network") { [weak self] a in
            guard let on = a.bool("on") else { return }
            BKLog.say("debug: network \(on ? "back" : "gone")")
            self?.loader.networkChanged(satisfied: on, metered: false)
            self?.services.offline = !on
            self?.device.pretend(online: on)
        }
        bridge.onNotice("debug.log") { a in BKLog.say("page: \(a.string("text", max: 8000) ?? "?")") }
        #endif
    }

    /// 2.5 MiB of the page's characters (src/platform/bridge.js, Android, desktop) in UTF-8 bytes at worst.
    static let storeSetMaxBytes = 3 * 2_621_440

    private func storeSet(_ a: [String: Any]) {
        guard let key = a.string("key", max: 200), let value = a.string("value", max: GameViewController.storeSetMaxBytes),
              let at = a.number("at"), let base = a.number("base"), at > 0, at < 9.0e15, base >= 0, base < 9.0e15,
              at == at.rounded(), base == base.rounded() else {
            BKLog.say("store.set: invalid arguments, dropped")
            return
        }
        switch store.set(key: key, value: value, at: Int64(at), base: Int64(base)) {
        case .written:
            BKLog.say("store.set: wrote \(key) at=\(Int64(at)) base=\(Int64(base)) (\(value.utf8.count) bytes)")
            bridge.scheduleRebuild()
        case .conflict(let mine):
            BKLog.say("store.set: refused \(key): base \(Int64(base)) is not the stored stamp \(mine.at); sent store.changed")
            bridge.send(event: "store.changed", data: ["key": key, "value": mine.v, "at": mine.at, "source": "conflict"])
        case .invalid(let why):
            BKLog.say("store.set: invalid \(why), dropped")
        case .overLimit(let why):
            BKLog.say("store.set: over the \(why) limit, dropped \(key)")
        case .unreadable:
            BKLog.say("store.set: \(key) could not be read at launch, dropped")
        }
    }

    private var gameIcon: URL { gameRoot.appendingPathComponent("assets/icons/icon-180.png") }

    private static func decodeImage(_ a: [String: Any]) -> (Data, String)? {
        guard let mime = a.string("mime", max: 40), mime == "image/jpeg" || mime == "image/png",
              let b64 = a.string("base64", max: 4 * 1024 * 1024), let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters),
              !data.isEmpty else { return nil }
        var name = a.string("name", max: 120) ?? "billionaire-kart"
        name = String(name.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) || "-_. ".unicodeScalars.contains($0) })
        if name.isEmpty { name = "billionaire-kart" }
        let ext = mime == "image/png" ? "png" : "jpg"
        if !name.lowercased().hasSuffix("." + ext) { name += "." + ext }
        return (data, name)
    }

    private func share(_ a: [String: Any], reply: @escaping BridgeHost.Reply) {
        var items: [Any] = []
        let text = a.string("text", max: 4000).flatMap { $0.isEmpty ? nil : $0 }
        // The picture goes first and names the sheet's header, so the player sees the poster they are sharing (with
        // the text first, iOS previews a plain text glyph).
        if let img = a.object("image") {
            guard let (data, _) = GameViewController.decodeImage(img), let image = UIImage(data: data) else {
                return reply(.failure(.invalid("image")))
            }
            let title = text ?? a.string("title", max: 400) ?? ""
            items.append(SharedPicture(image: image, title: title))
        }
        if let text { items.append(text) }
        if let u = a.string("url", max: 4000) {
            guard let url = URL(string: u), url.scheme?.lowercased() == "https" else { return reply(.failure(.invalid("url"))) }
            #if STORE_EDITION
            // left to itself, the sheet asks the website for the link's title and picture, and shows the website's edition
            items.append(SharedLink(url: url, title: a.string("title", max: 400) ?? "Billionaire Kart",
                                    icon: UIImage(contentsOfFile: gameRoot.appendingPathComponent("assets/icons/icon-180.png").path)))
            #else
            items.append(url)
            #endif
        }
        if items.isEmpty, let title = a.string("title", max: 400), !title.isEmpty { items.append(title) }
        guard !items.isEmpty else { return reply(.failure(.invalid("nothing to share"))) }
        // One sheet at a time: UIKit ignores a second present() and the first request would never be answered.
        guard presentedViewController == nil else {
            return reply(.failure(BridgeHost.Failure(code: "unavailable", message: "busy")))
        }
        // a room's link is SharePlay too
        let sheet = a.object("image") == nil ? system.sharePlay.sheet(link: a.string("url", max: 4000), text: text, title: a.string("title", max: 400), picture: a.object("thumb").flatMap(GameViewController.decodeImage).flatMap { UIImage(data: $0.0) }, items: items) : UIActivityViewController(activityItems: items, applicationActivities: nil)
        presentShare(sheet, anchor: a.object("anchor"), reply: reply)
    }

    private func shareVideo(_ a: [String: Any], reply: @escaping BridgeHost.Reply) {
        guard a.keys.allSatisfy({ ["mime", "base64", "anchor"].contains($0) }),
              a.string("mime") == "video/mp4", let text = a.string("base64", max: SharedVideo.maxBytes) else {
            return reply(.failure(.invalid("video")))
        }
        guard preparingVideo == nil, presentedViewController == nil else {
            return reply(.failure(.init(code: "unavailable", message: "busy")))
        }
        let anchor = a.object("anchor")
        preparingVideo = Task { [weak self] in
            defer { self?.preparingVideo = nil }
            guard let video = try? await SharedVideo.prepare(text) else { return reply(.failure(.invalid("video"))) }
            guard let self, !Task.isCancelled, self.bridge.isForeground(), self.viewIfLoaded?.window != nil, self.presentedViewController == nil else {
                return reply(.failure(.init(code: "unavailable", message: "busy")))
            }
            let sheet = UIActivityViewController(activityItems: [video.url], applicationActivities: nil)
            self.presentShare(sheet, anchor: anchor) { result in
                // Cancelling a target can leave the sheet open for another choice.
                withExtendedLifetime(video) { reply(result) }
            }
        }
    }

    private func presentShare(_ sheet: UIActivityViewController, anchor: [String: Any]?, reply: @escaping BridgeHost.Reply) {
        if let pop = sheet.popoverPresentationController {
            pop.sourceView = webView
            if display?.isUsingExternal == true {   // the game is on the TV: the sheet comes from the phone screen
                pop.sourceView = view
                pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            } else if let r = anchor, let x = r.number("x"), let y = r.number("y"), let w = r.number("w"), let h = r.number("h") {
                pop.sourceRect = CGRect(x: x, y: y, width: max(1, w), height: max(1, h))
            } else {
                pop.sourceRect = CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 1, height: 1)
            }
        }
        // UIKit calls this again when the player backs out of a target's own screen (Messages, Mail) and the sheet
        // stays up for another pick: answer when something was shared or the sheet itself is gone, once.
        var answered = false
        sheet.completionWithItemsHandler = { [weak sheet] activity, completed, _, _ in
            let finish = { (result: String) in
                guard !answered else { return }
                answered = true
                var value = ["result": result]
                // the app or action it went to ("com.apple.UIKit.activity.Message"): never a person or a conversation
                if completed { value["via"] = activity?.rawValue }
                reply(.success(value))
            }
            if completed { return finish("shared") }
            if activity == nil { return finish("cancelled") }
            // a target's screen was cancelled: if that also took the sheet away, the player is done
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                if sheet?.presentingViewController == nil { finish("cancelled") }
            }
        }
        present(sheet, animated: true)
    }

    private func saveImage(_ a: [String: Any], reply: @escaping BridgeHost.Reply) {
        guard let (data, name) = GameViewController.decodeImage(a) else { return reply(.failure(.invalid("image"))) }
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            DispatchQueue.main.async {
                guard status == .authorized || status == .limited else {
                    return reply(.failure(BridgeHost.Failure(code: "denied", message: "photos")))
                }
                PHPhotoLibrary.shared().performChanges({
                    let request = PHAssetCreationRequest.forAsset()
                    let options = PHAssetResourceCreationOptions()
                    options.originalFilename = name
                    request.addResource(with: .photo, data: data, options: options)
                }) { ok, _ in
                    DispatchQueue.main.async {
                        reply(ok ? .success(["result": "saved"]) : .failure(BridgeHost.Failure(code: "failed", message: "photos")))
                    }
                }
            }
        }
    }

    // MARK: orientation and system chrome (3.6.8)

    private func setOrientation(locked: Bool, upright: Bool = false) {
        guard locked != orientationLocked else { return }
        orientationLocked = locked
        BKLog.say("orientation: \(locked ? "landscape" : "any")\(isPad ? " (iPad: held once the game is sideways)" : "")")
        if #available(iOS 26.0, *) { setNeedsUpdateOfPrefersInterfaceOrientationLocked() }
        guard !isPad else { return }
        setNeedsUpdateOfSupportedInterfaceOrientations()
        guard !onTV, let scene = view.window?.windowScene else { return }
        // let go of, the screen stays sideways until the phone next moves: the page says when the phone is upright already
        guard locked || upright else { return }
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: locked ? .landscape : .portrait)) { error in
            BKLog.say("orientation: \(locked ? "landscape" : "portrait") request refused (\(error.localizedDescription))")
        }
    }

    /// The TV controller works either way up, even while the race is in landscape.
    private var onTV: Bool { display?.isUsingExternal == true }

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        if isPad { return .all }
        return orientationLocked && !onTV ? .landscape : .allButUpsideDown
    }

    /// The system's lock holds the screen the way it is now. An iPad cannot be turned from here, so a race begun upright
    /// must stay free to turn, and the lock waits until the game is sideways.
    @available(iOS 26.0, *)
    override var prefersInterfaceOrientationLocked: Bool {
        orientationLocked && !onTV && (!isPad || view.bounds.width > view.bounds.height)
    }

    // The iPad's window controls sit where Back goes. Ask UIKit for the clearance below the corner,
    // leaving the other edges to WebKit. A new page needs it even if the window has not moved.
    private var sentTop: CGFloat?

    private func windowInsets(newPage: Bool = false) {
        guard #available(iOS 26.0, *), isPad, viewIfLoaded?.window != nil else { return }
        let top = onTV ? 0 : max(view.safeAreaInsets.top, view.edgeInsets(for: .safeArea(cornerAdaptation: .vertical)).top)
        guard newPage || top != sentTop else { return }
        sentTop = top
        bridge.send(event: "screen.insets", data: ["t": top])
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        windowInsets()
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        guard #available(iOS 26.0, *), isPad else { return }
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.setNeedsUpdateOfPrefersInterfaceOrientationLocked() }
    }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { racing }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { racing ? .all : [] }

    /// iOS 27: UIKit tracks what this reads and calls it again when a display comes or goes.
    @available(iOS 26.0, *)
    override func updateProperties() {
        super.updateProperties()
        if #available(iOS 27.0, *) { display?.readAvailability() }
    }

    /// The game moved to the TV or back: orientation and system chrome follow (back on the phone, a race's landscape
    /// lock applies again).
    private func displayMoved() {
        windowInsets()
        services.refresh()
        if #available(iOS 26.0, *) { setNeedsUpdateOfPrefersInterfaceOrientationLocked() }
        setNeedsUpdateOfHomeIndicatorAutoHidden()
        setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
        guard !isPad else { return }
        setNeedsUpdateOfSupportedInterfaceOrientations()
        if orientationLocked && !onTV, let scene = view.window?.windowScene {
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape)) { error in
                BKLog.say("orientation: landscape request refused (\(error.localizedDescription))")
            }
        }
    }

    // MARK: navigation (3.4 navigation lock)

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        #if DEBUG
        if allowAnyNavigation { return decisionHandler(.allow) }
        #endif
        guard let target = action.targetFrame else {   // window.open / target=_blank
            openOutside(url)
            return decisionHandler(.cancel)
        }
        let origin = ShellConfig.origin(of: url)
        if target.isMainFrame {
            if let origin, config.isAllowed(origin: origin) {
                bridge.prepareForNavigation()
                return decisionHandler(.allow)
            }
            openOutside(url)   // any web page, the game's own site included
            return decisionHandler(.cancel)
        }
        // Subframes: the game has none; allow only our own origins and about:blank / about:srcdoc.
        if url.scheme == "about" || (origin.map { config.isAllowed(origin: $0) } ?? false) { return decisionHandler(.allow) }
        BKLog.say("nav: blocked a subframe load (\(url.scheme ?? "?"))")
        decisionHandler(.cancel)
    }

    private func openOutside(_ url: URL) {
        guard url.scheme?.lowercased() == "https" else {
            BKLog.say("nav: dropped a \(url.scheme ?? "?"): navigation")
            return
        }
        BKLog.say("nav: opening \(url.host ?? "") in the system browser")
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        bridge.pageChanged()
        device.pageChanged()
        haptics?.stop(reason: "page changed")
        pads.pageChanged()
        display?.pageChanged()
        MenuBar.shared.update(nil)
        resetScreenState(reason: "page changed")
        loader.didCommit()
    }

    /// What a page set with screen.orientation, screen.chrome, and screen.keepAwake belongs to that page: a new page
    /// (a reload mid-race, a crash restart) starts unlocked, with the menus' chrome and the idle timer on. The game
    /// itself sends these only when a race starts and ends, never at boot.
    private func resetScreenState(reason: String) {
        if keepAwake || UIApplication.shared.isIdleTimerDisabled {
            keepAwake = false
            UIApplication.shared.isIdleTimerDisabled = false
            BKLog.say("keepAwake: idle timer enabled (\(reason))")
        }
        if racing {
            racing = false
            BKLog.say("chrome: menus (\(reason))")
            setNeedsUpdateOfHomeIndicatorAutoHidden()
            setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
        }
        setOrientation(locked: false)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.becomeFirstResponder()
        #if DEBUG
        // -BKSelfTest motion-tap: press the capability page's motion button from native code, which WebKit runs as
        // a user gesture, so the motion permission path can be checked without a finger.
        // -BKScript <file>: run a test script (an async function body) in the page after every main-frame load and
        // log what it returns; the file is read each time, so it can change between runs without a rebuild.
        if let path = config.scriptPath, let js = try? String(contentsOfFile: path, encoding: .utf8) {
            let page = webView.url?.absoluteString.prefix(120) ?? ""
            BKLog.say("script: running \((path as NSString).lastPathComponent) on \(page)")
            webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
                switch result {
                case .success(let v): BKLog.say("script: result \(String(describing: v).prefix(4000))")
                case .failure(let e): BKLog.say("script: error \(e.localizedDescription.prefix(1000))")
                }
            }
        }
        if config.selfTest == "motion-tap" {
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                BKLog.say("selftest: pressing the motion button as a gesture")
                webView.evaluateJavaScript("document.getElementById('motion').click(); 1")
            }
        }
        #endif
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        loader.didFailProvisional(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        haptics?.stop(reason: "page ended")
        pads.stopAll(reason: "page ended")
        // the reload commits a new page and resets this too; after repeated crashes nothing reloads
        resetScreenState(reason: "page ended")
        // off the screen the system takes memory back, which says nothing about the game
        if problems.sharing, settings?.allowed != false, UIApplication.shared.applicationState != .background { device.webProcessEnded() }
        loader.webContentCrashed()
    }

    // MARK: UI delegate: windows and permissions (3.6.9)

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { openOutside(url) }
        return nil
    }

    /// Motion (flick to trick, tilt to steer) is granted without WebKit's prompt, to our own page in the main frame only.
    /// iOS itself asks nobody about it. The page may ask at any tap, and when it hears `motion.ask`.
    func webView(_ webView: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let o = origin.originString
        let grant = frame.isMainFrame && config.isAllowed(origin: o)
        BKLog.say("permission: motion for \(o): \(grant ? "grant" : "prompt")")
        decisionHandler(grant ? .grant : .prompt)
    }

    /// The player explicitly chose Scan. iOS owns camera authorization (including denial and
    /// restrictions). A WebKit .prompt here would ask a second time for our own bundled page.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let grant = loader.allowsCamera(origin: origin.originString, mainFrame: frame.isMainFrame, type: type,
                                        foreground: webView === self.webView && UIApplication.shared.applicationState != .background)
            && LoadController.mayRequestCamera()
        BKLog.say("permission: capture \(type.rawValue) for \(origin.originString): \(grant ? "grant" : "deny")")
        decisionHandler(grant ? .grant : .deny)
    }

    @available(iOS 27.0, *)
    func webView(_ webView: WKWebView, requestGeolocationPermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }

    // MARK: debug self-test

    #if DEBUG
    /// `-BKSelfTest late-fade`: 8 s in, the stopped screen comes up 50 ms after the splash began to fade; it must stay.
    private func runLateFadeTest() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
            self?.showSplash(true)
            self?.showSplash(false)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
                self?.showSplash(true)
                self?.showStopped()
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                    guard let self else { return }
                    BKLog.say("selftest: a second later the stopped screen is \(self.splash.isHidden ? "HIDDEN" : "up") (alpha \(self.splash.alpha))")
                }
            }
        }
    }

    /// `-BKSelfTest foreign-origin`: a page on an origin the bridge does not serve posts to it; the shell must drop
    /// both messages and the page must not get BKShell.
    private func runForeignOriginTest() {
        allowAnyNavigation = true
        let html = """
        <!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
        <body style="background:#0b1026;color:#fff;font:18px -apple-system;padding:60px 30px">
        <h2>Foreign origin test</h2><pre id=o style="white-space:pre-wrap"></pre><script>
        var o = document.getElementById('o');
        function say(t) { o.textContent += t + '\\n'; }
        say('origin: ' + location.origin); say('typeof BKShell: ' + typeof window.BKShell);
        var h = window.webkit.messageHandlers.bk;
        h.postMessage(JSON.stringify({v:1, cmd:'debug.log', args:{text:'FOREIGN ORIGIN MESSAGE WAS HANDLED'}}))
          .then(function (r) { say('notice answered: ' + r); }, function (e) { say('notice rejected: ' + e); });
        h.postMessage(JSON.stringify({v:1, id:1, cmd:'store.set', args:{key:'billionaire-kart-v2:foreign', value:'x', at:1, base:0}}))
          .then(function (r) { say('request answered: ' + r); }, function (e) { say('request rejected: ' + e); });
        </script>
        """
        BKLog.say("selftest: loading a page on https://example.invalid")
        webView.loadHTMLString(html, baseURL: URL(string: "https://example.invalid/"))
    }
    #endif
}

/// No page-supplied file name, URL, or accompanying message. Decode and inspect the local recording off the UI thread.
private final class SharedVideo {
    static let maxBytes = 16 * 1024 * 1024  // Base64 bytes
    private let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    var url: URL { directory.appendingPathComponent("Billionaire Kart.mp4") }

    static func prepare(_ text: String) async throws -> SharedVideo {
        guard let data = Data(base64Encoded: text), data.count >= 16, data[4..<8].elementsEqual("ftyp".utf8) else {
            throw BridgeHost.Failure.invalid("video")
        }
        let brand = String(decoding: data[8..<12], as: UTF8.self)
        guard brand.hasPrefix("iso") || ["mp41", "mp42", "avc1", "dash"].contains(brand) else {
            throw BridgeHost.Failure.invalid("video")
        }
        let video = SharedVideo()
        try FileManager.default.createDirectory(at: video.directory, withIntermediateDirectories: false)
        try data.write(to: video.url)
        let asset = AVURLAsset(url: video.url, options: [AVURLAssetReferenceRestrictionsKey: AVAssetReferenceRestrictions.forbidAll.rawValue])
        guard try await asset.load(.isPlayable), try await !asset.loadTracks(withMediaType: .video).isEmpty else {
            throw BridgeHost.Failure.invalid("video")
        }
        return video
    }

    deinit { try? FileManager.default.removeItem(at: directory) }
}

#if STORE_EDITION
/// A link for the share sheet whose header shows the game's own title and icon, with nothing fetched from the link.
private final class SharedLink: NSObject, UIActivityItemSource {
    let url: URL
    let title: String
    let icon: UIImage?

    init(url: URL, title: String, icon: UIImage?) {
        self.url = url
        self.title = title
        self.icon = icon
    }

    func activityViewControllerPlaceholderItem(_ controller: UIActivityViewController) -> Any { url }

    func activityViewController(_ controller: UIActivityViewController,
                                itemForActivityType activityType: UIActivity.ActivityType?) -> Any? { url }

    func activityViewControllerLinkMetadata(_ controller: UIActivityViewController) -> LPLinkMetadata? {
        let m = LPLinkMetadata()
        m.title = title
        if let icon { m.iconProvider = NSItemProvider(object: icon) }
        return m
    }
}
#endif

/// A picture for the share sheet whose header shows it, titled with the share's text (LPLinkMetadata).
private final class SharedPicture: NSObject, UIActivityItemSource {
    let image: UIImage
    let title: String

    init(image: UIImage, title: String) {
        self.image = image
        self.title = title
    }

    func activityViewControllerPlaceholderItem(_ controller: UIActivityViewController) -> Any { image }

    func activityViewController(_ controller: UIActivityViewController,
                                itemForActivityType activityType: UIActivity.ActivityType?) -> Any? { image }

    func activityViewControllerLinkMetadata(_ controller: UIActivityViewController) -> LPLinkMetadata? {
        let m = LPLinkMetadata()
        m.title = title
        m.imageProvider = NSItemProvider(object: image)
        m.iconProvider = NSItemProvider(object: image)
        return m
    }
}
