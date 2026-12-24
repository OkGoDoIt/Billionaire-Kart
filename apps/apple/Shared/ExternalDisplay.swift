import AVFAudio
import UIKit
import WebKit
import CoreText

// The game view moves to the external scene. The phone runs the bundled /pad/ controller with a
// local input bridge. Play here releases the external window for the rest of this connection.
// iOS 27 connects the scene when we enable the scene accessory. On 17–26 it comes by role.

/// The facts `display.changed` reports; pure, so it is unit-tested.
struct DisplayReport: Equatable {
    struct Screen: Equatable {
        let w: Int
        let h: Int
        let hz: Int
    }

    var external: Screen?
    var usingExternal = false

    /// `{external: {w, h, hz} | null, using: 'device' | 'external'}`; never 'external' without a screen.
    var data: [String: Any] {
        guard let s = external else { return ["external": NSNull(), "using": "device"] }
        return ["external": ["w": s.w, "h": s.h, "hz": s.hz], "using": usingExternal ? "external" : "device"]
    }

    /// The screen in pixels, landscape first (a TV reports its size the way it hangs).
    static func screen(points: CGSize, scale: CGFloat, hz: Int) -> Screen {
        let w = Int((points.width * scale).rounded()), h = Int((points.height * scale).rounded())
        return Screen(w: max(w, h), h: min(w, h), hz: max(0, hz))
    }

    /// `display.use` arguments: the target, or nil when they are not valid.
    static func target(_ args: [String: Any]) -> String? {
        guard let t = args["target"] as? String, t == "external" || t == "device" else { return nil }
        return t
    }

    /// How the TV is connected. (`miracast` and `cast` are Android's.)
    enum Link: String { case cable, airplay, other }

    /// Read off where the sound goes: nothing else says it without asking the player for a permission. Only the kind of an
    /// output is looked at, never its name, which can be "Ada's Bedroom TV". Nil when it says nothing about the TV: the
    /// phone's own speaker, headphones, and USB or Thunderbolt, which are a dock or a headset as often as a screen.
    static func link(_ outputs: [AVAudioSession.Port]) -> Link? {
        let links = Set(outputs.compactMap { port -> Link? in
            switch port {
            case .airPlay: return .airplay
            case .HDMI, .displayPort: return .cable   // an adapter, or a monitor with a USB-C cable
            default:
                if #available(iOS 27.0, *), port == .mediaDeviceExtension { return .other }
                return nil
            }
        })
        return links.count == 1 ? links.first : nil
    }
}

/// What led up to a `display.changed`: how the attempt to reach the TV went, and the last steps before a failure. Codes and
/// times only, never the name of a TV. Pure, on the clock it is given.
struct DisplayStory {
    enum By: String { case auto, player }
    /// The attempt failed, or the game came back. (`no_window` and `page_ended` are Android's: iOS refuses no window, and a
    /// page that ends is loaded again on the TV.)
    enum Why: String, CaseIterable {
        case noScene = "no_scene", noMove = "no_move", gone, notReady = "not_ready"
        case playHere = "play_here", game, lost, background
        case controller   // both at once
    }
    /// (`refused` is Android's.)
    enum Step: String, CaseIterable {
        case found, gone, resized, asked, auto, opening, open, moved, ready, home, front, behind, timeout, controller
        case pageEnded = "page_ended"
    }

    static let most = 20
    private let now: () -> ContinuousClock.Instant
    private var steps: [(at: ContinuousClock.Instant, step: Step)] = []
    private var attempt: (by: By, at: ContinuousClock.Instant)?
    /// For the next message. Without a reason: the game is on the TV.
    private var news: (why: Why?, failed: Bool)?
    private var there = false, inFront = false

    init(now: @escaping () -> ContinuousClock.Instant = { .now }) { self.now = now }

    /// The same thing again is one step: a TV says its size several times while it settles.
    mutating func note(_ step: Step) {
        guard step != steps.last?.step else { return }
        steps.append((now(), step))
        if steps.count > DisplayStory.most { steps.removeFirst() }
    }

    /// A TV is connected, or no longer. More than one place notices. `away`: iOS 27 says that it is gone to any app that is
    /// off the screen, so that is no step.
    mutating func tv(_ on: Bool, away: Bool = false) {
        guard on != there else { return }
        there = on
        if on { note(.found) } else if !away { note(.gone) }
    }

    /// The app is in front, with nothing over it, or no longer.
    mutating func front(_ on: Bool) {
        guard on != inFront else { return }
        inFront = on
        note(on ? .front : .behind)
    }

    mutating func begin(_ by: By) {
        attempt = (by, now())
        note(by == .auto ? .auto : .asked)
    }

    /// The game is on the TV.
    mutating func arrived() {
        note(.moved)
        news = (nil, false)
    }

    /// The game stays on the phone.
    mutating func failed(_ why: Why) { news = (why, true) }

    /// Nobody waits for the attempt any more.
    mutating func calledOff() { attempt = nil }

    /// The TV is gone in the middle of an attempt. `away`: only because the player left the app (iOS 27). That is no failure
    /// of an attempt that nobody asked for, and the game goes to the TV when they are back.
    mutating func interrupted(away: Bool) {
        if away, attempt?.by == .auto { calledOff() } else { failed(away ? .notReady : .gone) }
    }

    /// Why the game came back when its scene on the TV ended, from where the phone's own scene is. iOS 27 takes the TV's scene
    /// from an app that leaves the screen; before it, the game stays on the TV, until the phone is locked for example, and
    /// nobody is playing then. Whether the display is still "available" does not tell a lost TV apart: at that moment it is,
    /// unplugged or not. Under Control Center, where AirPlay is stopped, the app has not left. (A phone that is being locked
    /// turns the TV off a second before the app is off the screen: the page waits for that, src/game/tv-tally.js.)
    static func sceneEnded(phone: UIScene.ActivationState?) -> Why {
        phone == .foregroundActive || phone == .foregroundInactive ? .lost : .background
    }

    /// The game is on the phone again. A controller that does not work is a failure, too.
    mutating func back(_ why: Why) {
        note(.home)
        news = (why, why == .controller)
    }

    /// What belongs to the next message and to no other: each thing is told once.
    mutating func tell() -> [String: Any] {
        guard let (why, failed) = news else { return [:] }
        news = nil
        let time = now()
        func ms(_ since: ContinuousClock.Instant) -> Int { max(0, Int((time - since) / .milliseconds(1))) }
        var data: [String: Any] = [:]
        if failed { data["failed"] = true }
        if let why { data["why"] = why.rawValue }
        if failed || why == nil, let attempt {
            data["by"] = attempt.by.rawValue
            data["ms"] = ms(attempt.at)
        }
        if why != nil { attempt = nil }
        if failed || why == .lost {
            data["steps"] = steps.map { [ms($0.at), $0.step.rawValue] as [Any] }
            steps = []
        }
        return data
    }
}

final class ExternalDisplay {
    static let cap = "externalDisplay"
    static let controllerCap = "display.controller"
    /// The one instance, for `TVSceneDelegate` (the system creates scene delegates itself).
    private(set) static weak var shared: ExternalDisplay?

    private weak var bridge: BridgeHost?
    private weak var host: UIViewController?
    private weak var webView: WKWebView?
    private let gameRoot: URL

    /// The external scene while the system has one connected for us.
    private var scene: UIWindowScene?
    private var tvWindow: UIWindow?
    private var report = DisplayReport()
    private var lastSent: DisplayReport?
    private var story = DisplayStory()
    /// The iOS 27 accessory is switching on; the move happens when the scene connects.
    private var wantsExternal = false
    private var automatic: DispatchWorkItem?
    // A Play here tap or a failed handoff suppresses retries until the display detaches or
    // the player chooses the TV again. UIKit can disconnect a scene without detaching the TV.
    private var mirror = false
    private var remote: PlayingOnTVView?
    /// The game reports its screen once it can accept input.
    private var screen: String?
    /// iOS 27: the scene accessory registration (kept for the life of the app).
    private var registration: AnyObject?
    private var lastAvailable: Bool?
    private var screenObservers: [NSObjectProtocol] = []
    /// iOS 27: gives up on Play on TV when the system has not connected the scene a few seconds after the switch-on.
    private var switchOnTimeout: DispatchWorkItem?
    static let switchOnSeconds = 5.0

    /// The player's view of the phone while the game is on the TV: the host re-reads orientations from this.
    var isUsingExternal: Bool { report.usingExternal }
    /// Called when the game moves to the TV or back (the host updates orientation and chrome).
    var onChange: (() -> Void)?

    private init(bridge: BridgeHost, host: UIViewController, webView: WKWebView, gameRoot: URL) {
        self.bridge = bridge
        self.host = host
        self.webView = webView
        self.gameRoot = gameRoot
    }

    /// The system can show the game on a second screen: an iPhone or iPad running as itself (not an iPad app on a
    /// Mac, which has no external display scenes of its own).
    static var systemSupports: Bool {
        let idiom = UIDevice.current.userInterfaceIdiom
        return (idiom == .phone || idiom == .pad) && !ProcessInfo.processInfo.isiOSAppOnMac
    }

    /// Announces `externalDisplay` where the system can do it, and registers `display.use`. Returns nil elsewhere.
    static func attach(to bridge: BridgeHost, host: UIViewController, webView: WKWebView, gameRoot: URL) -> ExternalDisplay? {
        guard systemSupports else { return nil }
        let d = ExternalDisplay(bridge: bridge, host: host, webView: webView,
                                gameRoot: gameRoot)
        shared = d
        bridge.addCaps([cap, controllerCap, "display.automatic"])
        bridge.onNotice("display.use", cap: cap) { [weak d] a in
            guard let t = DisplayReport.target(a) else { return BKLog.say("display: display.use with bad arguments, dropped") }
            d?.use(external: t == "external")
        }
        bridge.onNotice("display.controls", cap: controllerCap, maxBytes: 1024) { [weak d] a in
            guard let remote = d?.remote, let controls = TVControls(a) else { return }
            remote.configure(controls)
        }
        #if DEBUG
        // Debug only, never announced: press the phone screen's buttons from a test script (no finger in the Simulator).
        bridge.onNotice("debug.tvButton") { [weak d] a in
            guard let name = a.string("name", max: 20) else { return }
            d?.remote?.debugPress(name)
        }
        #endif
        d.register()
        return d
    }

    // MARK: finding the screen

    private func register() {
        if #available(iOS 27.0, *) {
            guard let host else { return }
            let config = UISceneConfiguration(name: TVSceneDelegate.configurationName,
                                              sessionRole: .windowExternalDisplayNonInteractive)
            config.delegateClass = TVSceneDelegate.self
            let reg = host.registerSceneAccessory(.externalNonInteractive(sceneConfiguration: config))
            // Wait for the foreground game page to be ready for input before taking over the screen.
            reg.isEnabled = false
            registration = reg
            BKLog.say("display: scene accessory registered (available \(reg.isAvailable))")
            // updateProperties() follows isAvailable; screens coming and going are a second signal to read it again
            // (the Simulator's display can flicker on and off as it attaches, and one change was seen to go unheard).
            for name in ["UIScreenDidConnectNotification", "UIScreenDidDisconnectNotification"] {
                screenObservers.append(NotificationCenter.default.addObserver(forName: Notification.Name(name), object: nil,
                                                                              queue: .main) { [weak self] _ in
                    DispatchQueue.main.async { self?.readAvailability() }
                })
            }
        } else {
            BKLog.say("display: external display scenes come by role (iOS \(UIDevice.current.systemVersion))")
        }
        // A scene may already be up (iOS 17-26, a display plugged in before launch).
        for case let s as UIWindowScene in UIApplication.shared.connectedScenes
            where s.session.role == .windowExternalDisplayNonInteractive {
            sceneConnected(s)
        }
    }

    /// iOS 27: the host reads this inside `updateProperties()`, so UIKit calls it again whenever availability changes.
    @available(iOS 27.0, *)
    func readAvailability() {
        guard let reg = registration as? UISceneAccessoryRegistration else { return }
        let available = reg.isAvailable
        guard available != lastAvailable else { return }
        lastAvailable = available
        BKLog.say("display: an external display is \(available ? "available" : "gone")")
        if available {
            story.tv(true)
            if scene == nil { report.external = ExternalDisplay.screenBeforeConnecting() }
        } else if scene == nil {
            detached()
            if wantsExternal { story.interrupted(away: off) }
            wantsExternal = false
            switchAccessoryOff()
            return sendReport()
        }
        sendReport()
        scheduleAutomatic()
    }

    private func detached() {
        automatic?.cancel()
        automatic = nil
        mirror = false
        report.external = nil
        story.tv(false, away: off)
    }

    // Control Center can cover an already running game. Re-check after it closes, even when
    // the accessory became available while covered or the screen was connected before launch.
    func becameActive() {
        story.front(true)
        if #available(iOS 27.0, *) { readAvailability() }
        scheduleAutomatic()
    }

    private var canSwitch: Bool {
        report.external != nil && !report.usingExternal && !wantsExternal && !mirror &&
            screen != nil && screen != "pad" && phone == .foregroundActive
    }

    /// Where the phone's own scene is. (With a scene on the TV, `applicationState` can say "background" for a game in front.)
    private var phone: UIScene.ActivationState? { host?.view.window?.windowScene?.activationState }
    /// The app has left the screen, and with that the TV.
    private var off: Bool { DisplayStory.sceneEnded(phone: phone) == .background }

    private func scheduleAutomatic() {
        guard canSwitch, automatic == nil else { return }
        // A connecting display can briefly disappear while negotiating its geometry.
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.automatic = nil
            if self.canSwitch { self.use(external: true, by: .auto) }
        }
        automatic = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: work)
    }

    /// The external screen's size while no scene of ours is on it yet (iOS 27, before Play on TV). UIScreen.screens is
    /// the only place that says it; this function is marked deprecated itself so the call does not warn.
    @available(iOS, deprecated: 16.0)
    private static func screenBeforeConnecting() -> DisplayReport.Screen {
        guard let s = UIScreen.screens.first(where: { $0 !== UIScreen.main }) else { return DisplayReport.Screen(w: 0, h: 0, hz: 0) }
        return DisplayReport.screen(points: s.bounds.size, scale: s.scale, hz: s.maximumFramesPerSecond)
    }

    // MARK: the external scene (from TVSceneDelegate)

    func sceneConnected(_ s: UIWindowScene) {
        guard scene !== s else { return }
        scene = s
        report.external = DisplayReport.screen(points: s.screen.bounds.size, scale: s.screen.scale,
                                               hz: s.screen.maximumFramesPerSecond)
        let e = report.external!
        BKLog.say("display: external scene connected, \(e.w)x\(e.h) at \(e.hz) Hz")
        story.tv(true)
        story.note(.open)
        if wantsExternal { moveToTV() } else { sendReport(); scheduleAutomatic() }
    }

    func sceneChanged(_ s: UIWindowScene) {
        guard scene === s else { return }
        let was = report.external
        report.external = DisplayReport.screen(points: s.screen.bounds.size, scale: s.screen.scale,
                                               hz: s.screen.maximumFramesPerSecond)
        if report.external?.w != was?.w || report.external?.h != was?.h { story.note(.resized) }
        tvWindow?.frame = s.coordinateSpace.bounds
        sendReport()
    }

    /// The TV went away (unplugged, AirPlay ended, or the accessory switched off). If the game was on it, it comes
    /// back to the phone and a race pauses.
    func sceneDisconnected(_ s: UIWindowScene) {
        guard scene === s else { return }
        let wasOnTV = report.usingExternal
        scene = nil
        if wasOnTV {
            let why = DisplayStory.sceneEnded(phone: phone)
            BKLog.say("display: the TV's scene ended while the game was on it (\(why.rawValue))")
            if why == .lost { story.tv(false) }
            moveToPhone(why)
            pauseRace()
        }
        releaseTVWindow()
        var stillAvailable = false
        if #available(iOS 27.0, *), let reg = registration as? UISceneAccessoryRegistration {
            // The scene can end with the display still there (Play here switched the accessory off, the app went to
            // the background, the system took the scene back): the display stays reported. When it was unplugged,
            // isAvailable may still read true for a moment; readAvailability clears it once it reads false.
            stillAvailable = reg.isAvailable
            reg.isEnabled = false
            cancelSwitchOnTimeout()
            lastAvailable = nil
            DispatchQueue.main.async { [weak self] in self?.readAvailability() }
        }
        wantsExternal = false
        if !stillAvailable { detached() }
        BKLog.say("display: external scene disconnected\(stillAvailable ? " (display still attached)" : "")")
        sendReport()
    }

    /// The game has just come back to the phone and the player is not ready to drive: a race waits for Resume. The game
    /// pauses a race on any app.pause; app.resume brings the sound back only. In the background (or locked) only the
    /// pause: the scene's own resume follows when the player comes back. Menus have nothing to pause, and their music
    /// plays on.
    private func pauseRace() {
        guard screen == "race" else { return }
        bridge?.send(event: "app.pause", data: ["reason": "overlay"])
        let phone = self.phone
        BKLog.say("display: the phone's scene is \(phone.map { "\($0.rawValue)" } ?? "gone") (0 = active), app \(UIApplication.shared.applicationState.rawValue)")
        if phone == .foregroundActive {
            bridge?.send(event: "app.resume", data: ["reason": "overlay"])
        }
    }

    // MARK: moving the game

    private func use(external: Bool, by: DisplayStory.By = .player, why: DisplayStory.Why = .game) {
        automatic?.cancel()
        automatic = nil
        mirror = !external && report.external != nil
        if external {
            if wantsExternal { story.note(.asked) }   // and the attempt goes on
            guard !report.usingExternal, !wantsExternal else { return }
            story.begin(by)
            guard report.external != nil else { return fail(.notReady) }
            if scene != nil {
                if #available(iOS 27.0, *), let reg = registration as? UISceneAccessoryRegistration { reg.isEnabled = true }
                return moveToTV()
            }
            if #available(iOS 27.0, *), let reg = registration as? UISceneAccessoryRegistration {
                wantsExternal = true
                reg.isEnabled = true
                BKLog.say("display: switching the scene accessory on")
                story.note(.opening)
                // If the system never connects the scene, the tap must not move the game later, unasked.
                cancelSwitchOnTimeout()
                let timeout = DispatchWorkItem { [weak self] in self?.switchOnTimedOut() }
                switchOnTimeout = timeout
                DispatchQueue.main.asyncAfter(deadline: .now() + ExternalDisplay.switchOnSeconds, execute: timeout)
            } else { fail(.notReady) }
        } else {
            guard report.usingExternal || wantsExternal else { return }
            let wasOnTV = report.usingExternal
            moveToPhone(why)
            if wasOnTV { pauseRace() }
            switchAccessoryOff()
            sendReport()
        }
    }

    private func moveToTV() {
        wantsExternal = false
        cancelSwitchOnTimeout()
        guard let s = scene, let webView, let host else { return fail(.noMove) }
        let window = tvWindow ?? UIWindow(windowScene: s)
        window.backgroundColor = PlayingOnTVView.night
        let vc = TVViewController()
        window.rootViewController = vc
        window.isHidden = false
        tvWindow = window
        webView.removeFromSuperview()
        vc.view.addSubview(webView)
        vc.view.setNeedsLayout()
        vc.view.layoutIfNeeded()
        report.usingExternal = true
        story.arrived()
        let first = webView.becomeFirstResponder()
        showRemote(true, in: host)
        BKLog.say("display: the game is on the TV (\(Int(vc.view.bounds.width))x\(Int(vc.view.bounds.height)) points, page \(Int(webView.bounds.width))x\(Int(webView.bounds.height)); web view first responder \(first))")
        onChange?()
        sendReport()
    }

    private func fail(_ why: DisplayStory.Why) {
        story.failed(why)
        sendReport()
    }

    private func moveToPhone(_ why: DisplayStory.Why) {
        guard let webView, let host else { return }
        remote?.cancelInput()
        if webView.superview !== host.view {
            webView.removeFromSuperview()
            webView.transform = .identity
            webView.frame = host.view.bounds
            host.view.insertSubview(webView, at: 0)
        }
        // No window of ours stays on the external scene: before iOS 27 the scene stays connected, and a scene the app
        // gives no content to is mirrored by the system.
        releaseTVWindow()
        let wasOnTV = report.usingExternal
        report.usingExternal = false
        if wasOnTV { story.back(why) } else { story.calledOff() }
        wantsExternal = false
        showRemote(false, in: host)
        if wasOnTV { BKLog.say("display: the game is back on the phone (first responder \(webView.becomeFirstResponder()))") }
        onChange?()
    }

    private func releaseTVWindow() {
        guard let w = tvWindow else { return }
        w.isHidden = true
        w.rootViewController = nil
        w.windowScene = nil
        tvWindow = nil
        BKLog.say("display: TV window released (windows left on the external scene: \(scene?.windows.count ?? 0))")
    }

    private func cancelSwitchOnTimeout() {
        switchOnTimeout?.cancel()
        switchOnTimeout = nil
    }

    /// iOS 27: Play on TV was pressed, but no scene came. The accessory goes off again and the game stays here.
    private func switchOnTimedOut() {
        switchOnTimeout = nil
        guard wantsExternal, scene == nil else { return }
        BKLog.say("display: no external scene \(ExternalDisplay.switchOnSeconds) s after the switch-on, staying on the phone")
        wantsExternal = false
        mirror = true
        switchAccessoryOff()
        story.note(.timeout)
        fail(.noScene)
    }

    private func switchAccessoryOff() {
        cancelSwitchOnTimeout()
        if #available(iOS 27.0, *), let reg = registration as? UISceneAccessoryRegistration, reg.isEnabled {
            reg.isEnabled = false
            BKLog.say("display: scene accessory switched off")
        }
    }

    /// `display.changed`, now and to every new page (queued by the bridge until it says app.hello).
    private func sendReport() {
        let news = story.tell()   // just this once, never replayed with the next page's state
        guard news["failed"] != nil || report != lastSent else { return }   // the scene reports its geometry several times while it settles
        send(news)
    }

    private func send(_ news: [String: Any]) {
        lastSent = report
        var data = report.data
        // read each time: the sound can follow the picture to the TV late
        if report.external != nil { data["link"] = DisplayReport.link(AVAudioSession.sharedInstance().currentRoute.outputs.map(\.portType))?.rawValue }
        data.merge(news) { $1 }
        bridge?.send(event: "display.changed", data: data)
        BKLog.say("display: display.changed \(BridgeHost.json(data) ?? "")")
    }

    /// A new page: it learns the display state once it says hello.
    func pageChanged() {
        pageLeft()
        remote?.cancelInput()
        send([:])
    }

    private func pageLeft() {
        if screen != nil { story.note(.pageEnded) }
        screen = nil
    }

    // MARK: the phone screen

    private func showRemote(_ on: Bool, in host: UIViewController) {
        if on {
            let v = remote ?? PlayingOnTVView(gameRoot: gameRoot)
            v.onFailure = { [weak self, weak v] in
                guard let self, self.remote === v, self.isUsingExternal else { return }
                BKLog.say("display: controller failed, returning to phone")
                self.story.note(.controller)
                self.use(external: false, why: .controller)
            }
            v.onStep = { [weak self, weak v] step in
                guard let self, self.remote === v else { return }
                self.story.note(step)
            }
            v.onInput = { [weak self, weak v] input in
                guard let self, self.remote === v, self.isUsingExternal else { return }
                if input["action"] as? String == "mirror" { return self.use(external: false, why: .playHere) }
                self.bridge?.send(event: "display.input", data: input)
            }
            v.frame = host.view.bounds
            v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            if v.superview == nil { host.view.addSubview(v) }
            remote = v
        } else {
            remote?.removeFromSuperview()
            remote = nil
        }
    }

    /// The page's screen changed (from LoadController's app.state).
    func screenChanged(_ s: String?) {
        if s == nil { pageLeft() }
        screen = s
        scheduleAutomatic()
    }

    /// The app leaves the front. A thumb can go up while the phone is locked or covered by Control Center.
    func cancelInput() {
        story.front(false)
        remote?.cancelInput()
    }

    #if DEBUG
    /// `-BKShowTVScreen YES`: the phone screen over the game with no display attached, to look at it.
    func showRemoteForDebug() {
        guard let host else { return }
        showRemote(true, in: host)
        if let menu = TVControls(["mode": "menu"]) { remote?.configure(menu) }
        BKLog.say("display: showing the phone screen (debug)")
    }
    #endif
}

/// The external window's root: the web view fills it; the TV has no status bar or safe area to keep clear.
final class TVViewController: UIViewController {
    /// The page is laid out at full HD and shown larger. A 4K TV over AirPlay offers a window of 3840 by 2160 points: at
    /// that size every layer of the page has four times the pixels, on a device that also compresses each frame for the
    /// TV, and text with a size of its own comes out half as big.
    static func page(in size: CGSize) -> (size: CGSize, scale: CGFloat) {
        let scale = max(1, min(size.width / 1920, size.height / 1080))
        return (CGSize(width: size.width / scale, height: size.height / scale), scale)
    }

    override func loadView() {
        let v = UIView()
        v.backgroundColor = PlayingOnTVView.night
        view = v
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let page = Self.page(in: view.bounds.size)
        for sub in view.subviews {
            sub.transform = .identity
            sub.bounds = CGRect(origin: .zero, size: page.size)
            sub.center = CGPoint(x: view.bounds.midX, y: view.bounds.midY)
            sub.transform = CGAffineTransform(scaleX: page.scale, y: page.scale)
        }
    }

    override var prefersStatusBarHidden: Bool { true }
}

// MARK: - The phone screen while the game is on the TV

/// Limit artwork to the app's local filenames. Older game pages send only the first few fields.
struct TVControls {
    let data: [String: Any]

    init?(_ args: [String: Any]) {
        func asset(_ name: String) -> Bool {
            name.utf8.count <= 32 && name.utf8.allSatisfy {
                (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95
            }
        }
        guard let mode = args.string("mode"), ["menu", "race", "idle"].contains(mode),
              let handling = (args["handling"] ?? "classic") as? String,
              ["classic", "instant", "grip", "fixed", "smooth", "linear"].contains(handling),
              let rolls = (args["rolls"] ?? []) as? [String], rolls.count <= 32, rolls.allSatisfy(asset) else { return nil }
        var fields: [String: Any] = ["mode": mode, "handling": handling, "rolls": rolls]
        if let language = args.string("language", max: 16) { fields["language"] = language }
        for key in ["item", "racer", "say", "desc"] where args[key] != nil {
            guard let value = args.string(key, max: 256), key == "say" || key == "desc" || asset(value) else { return nil }
            fields[key] = value
        }
        for key in ["intro", "gasLeft", "gold", "roll"] where args[key] != nil {
            guard let flag = args.bool(key) else { return nil }
            fields[key] = flag
        }
        for key in ["p", "rank", "count", "tier", "uses"] where args[key] != nil {
            guard let n = args.number(key), (0...99).contains(n), n.rounded() == n else { return nil }
            fields[key] = n
        }
        data = fields
    }
}

/// Runs only the controller from this build. No shell bridge, saved game, or network pairing.
final class PlayingOnTVView: WKWebView, WKNavigationDelegate {
    static let night = UIColor(red: 0x0b / 255.0, green: 0x10 / 255.0, blue: 0x26 / 255.0, alpha: 1)
    static let ink = UIColor(red: 0x12 / 255.0, green: 0x14 / 255.0, blue: 0x2b / 255.0, alpha: 1)
    private static let controller = URL(string: ShellConfig.bundledOrigin + "/pad/")!
    var onInput: (([String: Any]) -> Void)?
    var onStep: ((DisplayStory.Step) -> Void)?
    var onFailure: (() -> Void)?
    private var latest: TVControls?
    private var ready = false

    // WKUserContentController retains its handlers.
    private final class Input: NSObject, WKScriptMessageHandler {
        weak var pad: PlayingOnTVView?
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let pad, message.webView === pad, message.frameInfo.isMainFrame,
                  message.frameInfo.request.url == PlayingOnTVView.controller,
                  let input = message.body as? [String: Any] else { return }
            if input["action"] as? String == "ready" {
                pad.ready = true
                pad.onStep?(.ready)
                if let latest = pad.latest { pad.configure(latest) }
            } else if pad.ready {
                pad.onInput?(input)
            }
        }
    }

    init(gameRoot: URL) {
        let config = WKWebViewConfiguration(), input = Input()
        config.websiteDataStore = .nonPersistent()
        config.setURLSchemeHandler(BundleSchemeHandler(root: gameRoot), forURLScheme: ShellConfig.bundledScheme)
        config.userContentController.add(input, name: "tvPad")
        super.init(frame: .zero, configuration: config)
        input.pad = self
        navigationDelegate = self
        isOpaque = false
        backgroundColor = Self.night
        scrollView.isScrollEnabled = false
        scrollView.contentInsetAdjustmentBehavior = .never
        load(URLRequest(url: Self.controller))
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
            // A retained game page may predate display.controls. Do not strand the player
            // on the Connecting screen if either side never becomes ready.
            guard let self, !self.ready || self.latest == nil else { return }
            self.onStep?(.timeout)
            self.onFailure?()
        }
    }

    required init?(coder: NSCoder) { fatalError() }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == true && action.request.url == Self.controller ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { onFailure?() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { onFailure?() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { onFailure?() }

    func configure(_ controls: TVControls) {
        latest = controls
        guard ready else { return }
        callAsyncJavaScript("await window.tvPad(data)", arguments: ["data": controls.data], in: nil, in: .page) { [weak self] result in
            if case .failure(let error) = result {
                BKLog.say("display: controller error \(error.localizedDescription)")
                self?.onFailure?()
            }
        }
    }

    func cancelInput() {
        guard ready else { return }
        evaluateJavaScript("window.tvPad(null)")
        onInput?(["steer": 0, "gas": false, "brake": false, "lifted": true])
    }

    #if DEBUG
    func debugPress(_ name: String) {
        if name == "release" { return cancelInput() }
        callAsyncJavaScript("""
            const pad = window.BKPad, t = pad.controls;
            const pointer = (el, type, id, x = 100, y = 100) => el.dispatchEvent(
                new PointerEvent(type, { bubbles: true, pointerId: id, clientX: x, clientY: y }));
            if (name === 'here') document.querySelector('.pad-disconnect').click();
            else if (name === 'pause') document.querySelector('.pad-pause, button.pad-back').click();
            else if (name === 'confirm') document.querySelector('.pad-ok').click();
            else if (name === 'item') {
                pointer(t.$.steerZone, 'pointerdown', 2);
                pointer(t.$.steerZone, 'pointerup', 2);
            } else if (name === 'gas' || name === 'brake') {
                const r = t.$.foot.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
                pointer(t.$.pedalZone, 'pointerdown', 1, x, y);
                if (name === 'brake') pointer(t.$.pedalZone, 'pointermove', 1, x, y + 100);
            } else if (name === 'steerRight' || name === 'steerLeft') {
                pointer(t.$.steerZone, 'pointerdown', 2);
                pointer(t.$.steerZone, 'pointermove', 2, name === 'steerRight' ? 250 : -50);
            } else {
                const b = document.querySelector('[data-k="' + name + '"]');
                pointer(b, 'pointerdown', 1);
                pointer(b, 'pointerup', 1);
            }
            """, arguments: ["name": name], in: nil, in: .page, completionHandler: nil)
    }
    #endif
}

/// The game's own font files (assets/fonts in the bundled copy), registered once for this process.
enum GameFonts {
    private static var done = false
    private(set) static var displayName: String?
    private(set) static var bodyName: String?

    static func register(from root: URL) {
        guard !done else { return }
        done = true
        for file in ["luckiestguy-latin.woff2", "fredoka-latin.woff2"] {
            let url = root.appendingPathComponent(file)
            guard let data = try? Data(contentsOf: url),
                  let descs = CTFontManagerCreateFontDescriptorsFromData(data as CFData) as? [CTFontDescriptor] else {
                BKLog.say("fonts: could not read \(file)")
                continue
            }
            // CoreText decodes woff2 into descriptors; their graphics fonts register for this process.
            for d in descs {
                var error: Unmanaged<CFError>?
                let cg = CTFontCopyGraphicsFont(CTFontCreateWithFontDescriptor(d, 0, nil), nil)
                if !CTFontManagerRegisterGraphicsFont(cg, &error) {
                    BKLog.say("fonts: \(file) not registered (\(error?.takeRetainedValue().localizedDescription ?? "?"))")
                }
            }
            if let d = descs.first, let name = CTFontDescriptorCopyAttribute(d, kCTFontNameAttribute) as? String {
                if file.hasPrefix("luckiest") { displayName = name } else { bodyName = name }
            }
        }
        BKLog.say("fonts: display font \(displayName.flatMap { UIFont(name: $0, size: 12) != nil ? $0 : nil } ?? "missing, using the system font")")
    }

    /// Fredoka at semibold (the game's body text), or the system's rounded face when the file could not be read.
    static func body(_ size: CGFloat) -> UIFont {
        if let n = bodyName, let f = UIFont(name: n, size: size) {
            // a variable font that starts at its lightest: ask for its 'wght' axis at 600, as the page's CSS does
            let wght = 0x7767_6874
            let d = f.fontDescriptor.addingAttributes([UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [wght: 600]])
            return UIFont(descriptor: d, size: size)
        }
        let base = UIFont.systemFont(ofSize: size, weight: .semibold)
        return base.fontDescriptor.withDesign(.rounded).map { UIFont(descriptor: $0, size: size) } ?? base
    }

    /// Luckiest Guy, or the system's heaviest rounded face when the file could not be read.
    static func display(_ size: CGFloat) -> UIFont {
        if let n = displayName, let f = UIFont(name: n, size: size) { return f }
        let base = UIFont.systemFont(ofSize: size, weight: .black)
        return base.fontDescriptor.withDesign(.rounded).map { UIFont(descriptor: $0, size: size) } ?? base
    }
}
