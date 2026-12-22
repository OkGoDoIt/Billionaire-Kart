import UIKit
import WebKit
import CoreText

// Play on TV (architecture 3.6.14, 9.2): a TV or monitor on a cable or AirPlay. The one web view moves into the
// external display's window when the page asks (`display.use`). The phone shows a native controller for the current
// menu or kart (`display.controls`), sends input straight to the game, and can always bring the picture back.
//
// iOS 27 and later: the game view controller registers a scene accessory (`externalNonInteractive`) and keeps it
// switched off, so the system mirrors the phone as it always has; Play on TV switches it on, the system connects the
// external scene, and `TVSceneDelegate` hands it here. iOS 17 to 26: the system connects the external scene on its own
// (the role is in Info.plist) and the window is put on it only when the page asks.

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
}

final class ExternalDisplay {
    static let cap = "externalDisplay"
    static let controllerCap = "display.controller"
    /// The one instance, for `TVSceneDelegate` (the system creates scene delegates itself).
    private(set) static weak var shared: ExternalDisplay?

    private weak var bridge: BridgeHost?
    private weak var host: UIViewController?
    private weak var webView: WKWebView?
    private let fontsRoot: URL

    /// The external scene while the system has one connected for us.
    private var scene: UIWindowScene?
    private var tvWindow: UIWindow?
    private var report = DisplayReport()
    private var lastSent: DisplayReport?
    /// The page asked for the TV and the iOS 27 accessory is switching on; the move happens when the scene connects.
    private var wantsExternal = false
    private var remote: PlayingOnTVView?
    /// The page's last app.state screen (nil while a new page has not said): the phone screen's button follows it.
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

    private init(bridge: BridgeHost, host: UIViewController, webView: WKWebView, fontsRoot: URL) {
        self.bridge = bridge
        self.host = host
        self.webView = webView
        self.fontsRoot = fontsRoot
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
                                fontsRoot: gameRoot.appendingPathComponent("assets/fonts"))
        shared = d
        bridge.addCaps([cap, controllerCap])
        bridge.onNotice("display.use", cap: cap) { [weak d] a in
            guard let t = DisplayReport.target(a) else { return BKLog.say("display: display.use with bad arguments, dropped") }
            d?.use(external: t == "external")
        }
        bridge.onNotice("display.controls", cap: controllerCap, maxBytes: 512) { [weak d] a in
            guard let remote = d?.remote, let controls = TVControls(a) else { return }
            remote.configure(controls)
        }
        #if DEBUG
        // Debug only, never announced: press the phone screen's buttons from a test script (no finger in the Simulator).
        bridge.onNotice("debug.tvButton") { [weak d] a in
            guard let name = a.string("name", max: 20) else { return }
            switch name {
            case "pause": d?.pausePressed()
            case "here": d?.playHerePressed()
            default: d?.remote?.debugPress(name)
            }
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
            // Off until the player picks Play on TV: until then the system mirrors the phone, as it does without us.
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
            if scene == nil { report.external = ExternalDisplay.screenBeforeConnecting() }
        } else if scene == nil {
            report.external = nil
            let failed = wantsExternal
            wantsExternal = false
            switchAccessoryOff()
            return sendReport(failed: failed)
        }
        sendReport()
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
        if wantsExternal { moveToTV() } else { sendReport() }
    }

    func sceneChanged(_ s: UIWindowScene) {
        guard scene === s else { return }
        report.external = DisplayReport.screen(points: s.screen.bounds.size, scale: s.screen.scale,
                                               hz: s.screen.maximumFramesPerSecond)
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
            BKLog.say("display: the TV went away while the game was on it")
            moveToPhone()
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
        if !stillAvailable { report.external = nil }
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
        let phone = host?.view.window?.windowScene?.activationState
        BKLog.say("display: the phone's scene is \(phone.map { "\($0.rawValue)" } ?? "gone") (0 = active), app \(UIApplication.shared.applicationState.rawValue)")
        if phone == .foregroundActive {
            bridge?.send(event: "app.resume", data: ["reason": "overlay"])
        }
    }

    // MARK: moving the game

    private func use(external: Bool) {
        if external {
            guard report.external != nil else { return sendReport(failed: true) }
            guard !report.usingExternal else { return }
            if scene != nil { return moveToTV() }
            if #available(iOS 27.0, *), let reg = registration as? UISceneAccessoryRegistration {
                wantsExternal = true
                reg.isEnabled = true
                BKLog.say("display: switching the scene accessory on")
                // If the system never connects the scene, the tap must not move the game later, unasked.
                cancelSwitchOnTimeout()
                let timeout = DispatchWorkItem { [weak self] in self?.switchOnTimedOut() }
                switchOnTimeout = timeout
                DispatchQueue.main.asyncAfter(deadline: .now() + ExternalDisplay.switchOnSeconds, execute: timeout)
            } else { sendReport(failed: true) }
        } else {
            guard report.usingExternal || wantsExternal else { return }
            let wasOnTV = report.usingExternal
            moveToPhone()
            if wasOnTV { pauseRace() }
            switchAccessoryOff()
            sendReport()
        }
    }

    private func moveToTV() {
        wantsExternal = false
        cancelSwitchOnTimeout()
        guard let s = scene, let webView, let host else { return }
        let window = tvWindow ?? UIWindow(windowScene: s)
        window.backgroundColor = PlayingOnTVView.night
        let vc = TVViewController()
        window.rootViewController = vc
        window.isHidden = false
        tvWindow = window
        webView.removeFromSuperview()
        webView.frame = vc.view.bounds
        vc.view.addSubview(webView)
        report.usingExternal = true
        let first = webView.becomeFirstResponder()
        showRemote(true, in: host)
        BKLog.say("display: the game is on the TV (\(Int(vc.view.bounds.width))x\(Int(vc.view.bounds.height)) points; web view first responder \(first))")
        onChange?()
        sendReport()
    }

    private func moveToPhone() {
        guard let webView, let host else { return }
        cancelInput()
        if webView.superview !== host.view {
            webView.removeFromSuperview()
            webView.frame = host.view.bounds
            host.view.insertSubview(webView, at: 0)
        }
        // No window of ours stays on the external scene: before iOS 27 the scene stays connected, and a scene the app
        // gives no content to is mirrored by the system.
        releaseTVWindow()
        let wasOnTV = report.usingExternal
        report.usingExternal = false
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
        switchAccessoryOff()
        sendReport(failed: true)
    }

    private func switchAccessoryOff() {
        cancelSwitchOnTimeout()
        if #available(iOS 27.0, *), let reg = registration as? UISceneAccessoryRegistration, reg.isEnabled {
            reg.isEnabled = false
            BKLog.say("display: scene accessory switched off")
        }
    }

    /// `display.changed`, now and to every new page (queued by the bridge until it says app.hello).
    private func sendReport(failed: Bool = false) {
        guard failed || report != lastSent else { return }   // the scene reports its geometry several times while it settles
        lastSent = report
        var data = report.data
        if failed { data["failed"] = true } // just this attempt, never replayed with the next page's state
        bridge?.send(event: "display.changed", data: data)
        let e = report.external.map { "\($0.w)x\($0.h)@\($0.hz)" } ?? "none"
        BKLog.say("display: display.changed external \(e), using \(report.usingExternal ? "external" : "device")")
    }

    /// A new page: it learns the display state once it says hello.
    func pageChanged() {
        remote?.configure(nil)
        lastSent = report
        bridge?.send(event: "display.changed", data: report.data)
    }

    // MARK: the phone screen

    private func showRemote(_ on: Bool, in host: UIViewController) {
        if on {
            let v = remote ?? PlayingOnTVView(fontsRoot: fontsRoot)
            v.onPause = { [weak self] in self?.pausePressed() }
            v.onPlayHere = { [weak self] in self?.playHerePressed() }
            v.onInput = { [weak self] input in
                guard let self, self.isUsingExternal else { return }
                self.bridge?.send(event: "display.input", data: input)
            }
            v.show(screen: screen)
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
        screen = s
        remote?.show(screen: s)
    }

    /// A thumb can go up while the phone is locked or covered by Control Center.
    func cancelInput() { remote?.cancelInput() }

    private func pausePressed() {
        cancelInput()
        BKLog.say("display: \(remote?.backLabel ?? "hidden") pressed (app.back)")
        // app.back is the game's Escape: pause in a race, back in menus (9.2), on iOS only from this button.
        bridge?.send(event: "app.back")
    }

    private func playHerePressed() {
        BKLog.say("display: Play here pressed")
        use(external: false)
    }

    #if DEBUG
    /// `-BKShowTVScreen YES`: the phone screen over the game with no display attached, to look at it.
    func showRemoteForDebug() {
        guard let host else { return }
        showRemote(true, in: host)
        BKLog.say("display: showing the phone screen (debug)")
    }
    #endif
}

/// The external window's root: the web view fills it; the TV has no status bar or safe area to keep clear.
final class TVViewController: UIViewController {
    override func loadView() {
        let v = UIView()
        v.backgroundColor = PlayingOnTVView.night
        view = v
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        for sub in view.subviews { sub.frame = view.bounds }
    }

    override var prefersStatusBarHidden: Bool { true }
}

// MARK: - The phone screen while the game is on the TV

/// A page requests only the controls that have a kart to drive. Older pages send nothing and get the
/// original Back / Pause and Play here screen. Artwork always comes from the app's own edition.
struct TVControls: Equatable {
    enum Mode: String { case menu, race, idle }
    enum Handling: String { case classic, instant, grip, fixed, smooth, linear }
    let mode: Mode
    let intro: Bool
    let gasLeft: Bool
    let handling: Handling
    let item: String
    let racer: String

    init?(_ args: [String: Any]) {
        func asset(_ key: String) -> String? {
            guard args[key] != nil else { return "" }
            guard let name = args.string(key, max: 32), name.utf8.allSatisfy({
                (97...122).contains($0) || (48...57).contains($0) || $0 == 45 || $0 == 95
            }) else { return nil }
            return name
        }
        guard let mode = Mode(rawValue: args.string("mode", max: 8) ?? ""),
              let handling = Handling(rawValue: (args["handling"] ?? "classic") as? String ?? ""),
              let gasLeft = args["gasLeft"] == nil ? false : args.bool("gasLeft"),
              let intro = args["intro"] == nil ? false : args.bool("intro"),
              let item = asset("item"), let racer = asset("racer") else { return nil }
        self.mode = mode
        self.intro = intro
        self.handling = handling
        self.gasLeft = gasLeft
        self.item = item
        self.racer = racer
    }
}

/// The two thumbs are independent. Every change carries both of them so an item tap never interrupts GO.
/// The game applies the steering curve, drift, acceleration assist, and release behavior in its own input loop.
struct TVDrive {
    struct Frame: Equatable {
        var steer: CGFloat = 0
        var pastStop = false
        var gas = false
        var brake = false
        var fire = false
        var lifted = false

        var data: [String: Any] {
            ["steer": Double(steer), "pastStop": pastStop, "gas": gas, "brake": brake, "fire": fire, "lifted": lifted]
        }
    }

    var frame = Frame()
    private var start: CGPoint?
    private var origin: CGFloat = 0
    private var downAt: TimeInterval = 0
    private var moved = false
    private var pedalY: CGFloat?
    private var history: [(at: TimeInterval, y: CGFloat)] = []
    private var flickAt = -Double.infinity

    // Match the gesture distances in src/ui/touch.js. Classic follows the thumb beyond full lock.
    // Fixed measures from the drawn center. Linear keeps the original center and drifts past the stop.
    mutating func wheel(_ phase: UITouch.Phase, at p: CGPoint, time: TimeInterval,
                        center: CGFloat, travel: CGFloat, handling: TVControls.Handling) -> Frame? {
        if phase == .began {
            start = p
            origin = handling == .fixed ? center : p.x
            downAt = time
            moved = false
        }
        guard let start else { return nil }
        if hypot(p.x - start.x, p.y - start.y) >= (handling == .classic ? 12 : 7) { moved = true }
        if phase == .ended || phase == .cancelled {
            self.start = nil
            frame.steer = 0
            frame.pastStop = false
            var release = frame
            release.lifted = true
            release.fire = phase == .ended && !moved && time - downAt < 0.23
            return release
        }
        let before = frame
        let delta = p.x - origin
        frame.steer = max(-1, min(1, delta / max(1, travel)))
        frame.pastStop = handling == .linear && abs(delta) >= travel * 1.2
        if abs(delta) > travel && handling != .fixed && handling != .linear { origin = p.x - frame.steer * travel }
        return before != frame || phase == .began ? frame : nil
    }

    mutating func pedal(_ phase: UITouch.Phase, y: CGFloat, time: TimeInterval) -> Frame? {
        if phase == .began {
            pedalY = y
            flickAt = -Double.infinity
        }
        guard let pedalY else { return nil }
        if phase == .ended || phase == .cancelled {
            self.pedalY = nil
            history.removeAll(keepingCapacity: true)
            frame.gas = false
            frame.brake = false
            return frame
        }
        let before = frame
        let pull = y - pedalY
        frame.brake = pull > 26
        frame.gas = !frame.brake
        // A stationary thumb sends no moves. Keep its last position as the start of
        // the next flick, but never count travel back up from the brake.
        if pull > 15.6 {
            history.removeAll(keepingCapacity: true)
        } else {
            if let last = history.last, time - last.at >= 0.26 {
                history = [(time, last.y)]
            } else {
                history.removeAll { time - $0.at >= 0.26 }
            }
            history.append((time, min(y, pedalY)))
        }
        if time - flickAt >= 0.4 && history.contains(where: { $0.y - y >= 44 }) {
            flickAt = time
            history.removeAll(keepingCapacity: true)
            return useItem()
        }
        return before != frame ? frame : nil
    }

    func useItem() -> Frame {
        var tap = frame
        tap.fire = true
        return tap
    }

    mutating func clear() -> Frame? {
        guard start != nil || pedalY != nil || frame != Frame() else { return nil }
        self = TVDrive()
        return Frame(lifted: true)
    }
}

/// Native controls stay on the device while the only game view fills the TV. In particular the two
/// touch zones never travel through phone pairing, another web view, or a network.
final class PlayingOnTVView: UIView {
    static let night = UIColor(red: 0x0b / 255.0, green: 0x10 / 255.0, blue: 0x26 / 255.0, alpha: 1)
    static let ink = UIColor(red: 0x12 / 255.0, green: 0x14 / 255.0, blue: 0x2b / 255.0, alpha: 1)

    var onPause: (() -> Void)?
    var onPlayHere: (() -> Void)?
    var onInput: (([String: Any]) -> Void)?

    private let assets: URL
    private let background = UIImageView()
    private var portraitBackground: Bool?
    private let heading = UILabel()
    private let pause = GameButton(bkText("Pause"))
    private let playHere = GameButton(bkText("Play here"))
    private let arrows = ["up", "down", "left", "right"].map { GameButton(bkText($0.capitalized), arrow: $0) }
    private let ok = GameButton(bkText("OK"), face: .gold)
    private let portrait = UIImageView()
    private let item = GameButton(bkText("Use"), face: .item)
    private let wheel = TVZone()
    private let pedal = TVZone()
    private let track = UIView()
    private let knob = GameButton("")
    private let foot = GameButton(bkText("GO"), face: .go)
    private let steerHint = UILabel()
    private let brakeHint = UILabel()
    private var travel: CGFloat = 46
    private var controls: TVControls?
    private var screen: String?
    private var drive = TVDrive()

    init(fontsRoot: URL) {
        assets = fontsRoot.deletingLastPathComponent()
        GameFonts.register(from: fontsRoot)
        super.init(frame: .zero)
        backgroundColor = PlayingOnTVView.night
        background.contentMode = .scaleAspectFill
        heading.text = bkText("Playing on TV")
        heading.textColor = .white
        heading.textAlignment = .center
        heading.adjustsFontSizeToFitWidth = true
        heading.accessibilityTraits = .header
        heading.shadowColor = PlayingOnTVView.ink
        heading.shadowOffset = CGSize(width: 0, height: 4)
        portrait.contentMode = .scaleAspectFill
        portrait.backgroundColor = UIColor(red: 0.22, green: 0.71, blue: 1, alpha: 1)
        portrait.layer.borderWidth = 4
        portrait.layer.borderColor = UIColor.white.cgColor
        portrait.clipsToBounds = true

        for v in [background, heading, portrait, wheel, pedal, pause, playHere, ok, item] { addSubview(v) }
        pause.addAction(UIAction { [weak self] _ in self?.onPause?() }, for: .touchUpInside)
        playHere.addAction(UIAction { [weak self] _ in self?.onPlayHere?() }, for: .touchUpInside)
        for button in arrows + [ok] {
            addSubview(button)
            let action = button.arrow ?? "confirm"
            button.addAction(UIAction { [weak self] _ in self?.onInput?(["action": action]) }, for: .touchUpInside)
        }
        item.accessibilityLabel = bkText("Use item")
        item.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            self.send(self.drive.useItem())
        }, for: .touchUpInside)

        track.backgroundColor = PlayingOnTVView.ink
        track.layer.borderColor = UIColor.white.cgColor
        track.layer.borderWidth = 3
        for side in ["left", "right"] {
            let arrow = UIImageView(image: UIImage(systemName: "chevron." + side, withConfiguration: UIImage.SymbolConfiguration(weight: .black)))
            arrow.tintColor = .white
            arrow.contentMode = .scaleAspectFit
            track.addSubview(arrow)
        }
        for v in [track, knob, foot] { v.isUserInteractionEnabled = false }
        wheel.addSubview(track)
        wheel.addSubview(knob)
        pedal.addSubview(foot)
        steerHint.text = bkText("Slide to steer")
        brakeHint.text = bkText("Pull down to brake or reverse")
        for label in [steerHint, brakeHint] {
            label.textColor = .white
            label.textAlignment = .center
            label.numberOfLines = 2
            label.adjustsFontSizeToFitWidth = true
            label.shadowColor = PlayingOnTVView.ink
            label.shadowOffset = CGSize(width: 0, height: 2)
        }
        wheel.addSubview(steerHint)
        pedal.addSubview(brakeHint)

        wheel.onTouch = { [weak self] phase, p, time in
            guard let self, let c = self.controls else { return }
            let frame = self.drive.wheel(phase, at: p, time: time, center: self.track.center.x,
                                         travel: self.travel, handling: c.handling)
            self.send(frame)
        }
        pedal.onTouch = { [weak self] phase, p, time in
            guard let self else { return }
            let frame = self.drive.pedal(phase, y: p.y, time: time)
            self.send(frame)
        }
        wheel.isAccessibilityElement = true
        wheel.accessibilityLabel = bkText("Steer")
        wheel.accessibilityTraits = .adjustable
        wheel.accessibilityHint = bkText("Adjust to turn left or right. Double-tap to straighten.")
        wheel.adjust = { [weak self] amount in
            guard let self else { return }
            self.drive.frame.steer = amount == 0 ? 0 : max(-1, min(1, self.drive.frame.steer + CGFloat(amount) / 2))
            var input = self.drive.frame
            input.lifted = input.steer == 0
            self.send(input)
        }
        pedal.isAccessibilityElement = true
        pedal.accessibilityLabel = bkText("Accelerate")
        pedal.accessibilityTraits = .button
        pedal.accessibilityHint = bkText("Double-tap to start or stop accelerating.")
        pedal.adjust = { [weak self] _ in
            guard let self else { return }
            self.drive.frame.gas.toggle()
            self.drive.frame.brake = false
            self.send(self.drive.frame)
        }
        pedal.accessibilityCustomActions = [UIAccessibilityCustomAction(name: bkText("Brake or reverse")) { [weak self] _ in
            guard let self else { return false }
            self.drive.frame.brake.toggle()
            self.drive.frame.gas = false
            self.send(self.drive.frame)
            return true
        }]
        configure(nil)
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    /// The game's Escape (app.back) pauses a race, resumes from a pause card, and goes back in menus.
    static func backLabel(screen: String?, intro: Bool = false) -> String? {
        switch screen {
        case "race": return intro ? "Skip" : "Pause"
        case "pause", "onlinePause": return "Resume"
        case nil, "title", "results", "cupResults", "onlineResults": return nil
        default: return "Back"
        }
    }

    func show(screen: String?) {
        if screen != "race" { cancelInput() }
        self.screen = screen
        updateBack()
    }

    var backLabel: String? { Self.backLabel(screen: screen, intro: controls?.intro == true) }

    private func updateBack() {
        if let backLabel { pause.title = bkText(backLabel) }
        let hide = backLabel == nil
        if pause.isHidden != hide {
            pause.isHidden = hide
            // Older pages have no display.controls message to relayout Play here when Pause appears.
            setNeedsLayout()
        }
    }

    func configure(_ c: TVControls?) {
        if c?.mode != controls?.mode || c?.gasLeft != controls?.gasLeft || c?.handling != controls?.handling {
            cancelInput()
        }
        let race = c?.mode == .race
        wheel.isHidden = !race
        pedal.isHidden = !race
        for b in arrows + [ok] { b.isHidden = c?.mode != .menu }
        if c?.racer != controls?.racer {
            portrait.image = artwork("portraits", c?.racer)
        }
        if c?.item != controls?.item {
            item.art = artwork("items", c?.item)
        }
        item.isHidden = !race || c?.item == ""
        background.alpha = c?.mode == .menu ? 0.62 : 0.25
        controls = c
        updateBack()
        setNeedsLayout()
    }

    private func artwork(_ directory: String, _ key: String?) -> UIImage? {
        guard let key, !key.isEmpty else { return nil }
        return UIImage(contentsOfFile: assets.appendingPathComponent("\(directory)/\(key).webp").path)
    }

    func cancelInput() {
        let release = drive.clear()
        send(release)
    }

    private func send(_ state: TVDrive.Frame?) {
        guard let state, controls?.mode == .race else { return }
        reflect(state)
        onInput?(state.data)
    }

    private func reflect(_ state: TVDrive.Frame) {
        knob.center = CGPoint(x: track.center.x + state.steer * travel, y: track.center.y)
        foot.isHighlighted = state.gas || state.brake
        if (foot.face == .brake) != state.brake {
            foot.title = state.brake ? bkText("Brake") : bkText("GO")
            foot.face = state.brake ? .brake : .go
        }
        if UIAccessibility.isVoiceOverRunning {
            let amount = Int(abs(state.steer) * 100)
            wheel.accessibilityValue = amount == 0 ? bkText("Straight") : bkText(state.steer < 0 ? "{amount}% left" : "{amount}% right", ["amount": String(amount)])
            pedal.accessibilityValue = state.brake ? bkText("Braking") : state.gas ? bkText("On") : bkText("Off")
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        var safe = safeAreaInsets
        if #available(iOS 26.0, *), traitCollection.userInterfaceIdiom == .pad {
            safe.top = max(safe.top, edgeInsets(for: .safeArea(cornerAdaptation: .vertical)).top)
        }
        let box = bounds.inset(by: safe).insetBy(dx: 10, dy: 10)
        guard box.width > 0, box.height > 0 else { return }
        let tall = box.height > box.width
        if portraitBackground != tall {
            portraitBackground = tall
            background.image = UIImage(contentsOfFile: assets.appendingPathComponent(tall ? "bridge-portrait.webp" : "bridge-wide.webp").path)
        }
        background.frame = bounds
        let short = min(box.width, box.height)
        let bar = max(46, min(68, short * 0.15))
        let w = min(box.width * 0.46, bar * 2.85)
        let narrow = box.width < 510
        let titleH = min(68, short * 0.145)
        let row = narrow ? CGRect(x: box.minX, y: box.minY + bar + 16, width: box.width, height: titleH)
                         : CGRect(x: box.minX + w + 10, y: box.minY, width: box.width - 2*w - 20, height: bar)
        heading.frame = row
        heading.font = GameFonts.display(titleH * 0.78)
        playHere.frame = CGRect(x: box.minX, y: box.minY, width: w, height: bar)
        pause.frame = CGRect(x: box.maxX - w, y: box.minY, width: w, height: bar)
        let area = CGRect(x: box.minX, y: row.maxY + 8, width: box.width, height: max(0, box.maxY - row.maxY - 8))
        if controls?.mode == .menu {
            portrait.isHidden = true
            let key = max(44, min(94, (area.width / 2 - 8) / 3.2, area.height / 3.4))
            let dx = min(area.width / 4, key * 2.6)
            let y = tall ? max(area.midY, area.maxY - 2.3 * key) : area.midY + min(0.12 * area.height, area.height / 2 - key * 1.7)
            let gap = key * 1.09
            for (button, offset) in zip(arrows, [(0,-1), (0,1), (-1,0), (1,0)]) {
                button.bounds.size = CGSize(width: key, height: key)
                button.center = CGPoint(x: area.minX + dx + CGFloat(offset.0) * gap, y: y + CGFloat(offset.1) * gap)
            }
            ok.bounds.size = CGSize(width: key * 2.3, height: key * 2.3)
            ok.center = CGPoint(x: area.maxX - dx, y: y)
        } else if controls?.mode == .race {
            layoutRace(in: area, tall: tall, short: short)
        } else {
            portrait.isHidden = true
            // The original two actions, also for watching and for a kart driven by a separate controller.
            heading.frame = CGRect(x: box.minX, y: box.midY - bar * 1.8, width: box.width, height: bar)
            let width = min(320, box.width - 20)
            pause.frame = CGRect(x: box.midX - width / 2, y: box.midY - bar * 0.4, width: width, height: bar)
            playHere.frame = pause.frame.offsetBy(dx: 0, dy: pause.isHidden ? 0 : bar + 16)
        }
    }

    private func layoutRace(in area: CGRect, tall: Bool, short: CGFloat) {
        let width = area.width / 2
        let left = CGRect(origin: area.origin, size: CGSize(width: width, height: area.height))
        let right = left.offsetBy(dx: width, dy: 0)
        if wheel.bounds.size != left.size { cancelInput() }
        wheel.frame = controls?.gasLeft == true ? right : left
        pedal.frame = controls?.gasLeft == true ? left : right
        let size = min(184, width * 0.68, area.height * 0.56)
        let y = max(area.height * 0.5, area.height - size * 0.6 - min(90, max(46, short * 0.15)))
        let x = min(width / 2, max(110, size * 0.92))
        let wheelX = wheel.frame.minX == left.minX ? x : width - x
        // Keep the thumb travel and chevrons clear of each other and leave a gap either side of the racer.
        let reach = max(46, short * 0.15)
        let knobSize = min(size * 0.58, width * 0.33, reach * 1.32)
        travel = max(1, min(reach, x - knobSize / 2 - 8))
        track.bounds.size = CGSize(width: travel * 2 + knobSize + 10, height: knobSize)
        track.center = CGPoint(x: wheelX, y: y)
        track.layer.cornerRadius = knobSize / 2
        for (index, glyph) in track.subviews.enumerated() {
            let icon = knobSize * 0.36
            glyph.bounds.size = CGSize(width: icon, height: icon)
            glyph.center = CGPoint(x: index == 0 ? knobSize * 0.4 : track.bounds.width - knobSize * 0.4, y: knobSize / 2)
        }
        knob.bounds.size = CGSize(width: knobSize, height: knobSize)
        foot.bounds.size = CGSize(width: size, height: size)
        foot.center = CGPoint(x: width - wheelX, y: y)
        reflect(drive.frame)
        let hintY = y + size * 0.5 + 10
        let font = max(14, min(20, width * 0.084, (area.height - hintY) * 0.38))
        for hint in [steerHint, brakeHint] {
            hint.font = GameFonts.body(font)
            let center = hint === steerHint ? wheelX : width - wheelX
            hint.frame = CGRect(x: center - x + 2, y: hintY, width: x * 2 - 4, height: min(area.height - hintY, font * 2.6))
        }
        let high = tall || area.width < 500
        let span = high ? max(0, y - size * 0.65) : area.height
        let gap = 2 * (width - x - 12) - max(track.bounds.width, size)
        let side = max(0, min(220, span * 0.64, high ? width * 1.2 : gap))
        let top = area.minY + max(0, span - side * 1.28) / 2
        portrait.isHidden = portrait.image == nil || side < 80
        portrait.frame = CGRect(x: area.midX - side / 2, y: top, width: side, height: side)
        portrait.layer.cornerRadius = side * 0.15
        let s = max(48, min(side * 0.52, 100))
        item.bounds.size = CGSize(width: s, height: s)
        item.center = CGPoint(x: area.midX, y: portrait.isHidden ? area.minY + max(s / 2, span / 2) : portrait.frame.maxY)
    }

    #if DEBUG
    func debugPress(_ name: String) {
        switch name {
        case "up", "down", "left", "right", "confirm":
            if controls?.mode == .menu { onInput?(["action": name]) }
        case "item": send(drive.useItem())
        case "gas", "brake":
            drive.frame.gas = name == "gas"
            drive.frame.brake = name == "brake"
            send(drive.frame)
        case "steerLeft", "steerRight":
            drive.frame.steer = name == "steerLeft" ? -1 : 1
            send(drive.frame)
        case "release": cancelInput()
        default: break
        }
    }
    #endif
}

/// Each half owns a thumb, even when it slides across the middle or an item is pressed at the same time.
private final class TVZone: UIView {
    var onTouch: ((UITouch.Phase, CGPoint, TimeInterval) -> Void)?
    var adjust: ((Int) -> Void)?

    override func accessibilityActivate() -> Bool { adjust?(0); return true }
    override func accessibilityIncrement() { adjust?(1) }
    override func accessibilityDecrement() { adjust?(-1) }

    private func read(_ touches: Set<UITouch>) {
        guard let touch = touches.first else { return }
        onTouch?(touch.phase, touch.location(in: self), touch.timestamp)
    }
    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) { read(touches) }
    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) { read(touches) }
    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) { read(touches) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { read(touches) }
}

/// The menus' beveled white buttons, gold confirmation, and the phone controller's round mint pedal.
private final class GameButton: UIControl {
    enum Face {
        case paper, gold, go, brake, item

        var colors: [CGColor] {
            let pair: [Int]
            switch self {
            case .paper: pair = [0xffffff, 0xe8ecf7]
            case .gold: pair = [0xfff0a0, 0xffbd14]
            case .go: pair = [0x8dffd6, 0x14b981]
            case .brake: pair = [0xffb0be, 0xd8355a]
            case .item: pair = [0x3a4170, 0x0b0d20]
            }
            return pair.map { UIColor(red: CGFloat($0 >> 16)/255, green: CGFloat(($0 >> 8) & 255)/255,
                                      blue: CGFloat($0 & 255)/255, alpha: 1).cgColor }
        }
    }

    private let label = UILabel()
    private let fill = CAGradientLayer()
    private let icon = UIImageView()
    let arrow: String?
    var face: Face { didSet { fill.colors = face.colors } }
    var title: String {
        get { label.text ?? "" }
        set { label.text = newValue; accessibilityLabel = newValue }
    }
    var art: UIImage? {
        get { icon.image }
        set { icon.image = newValue; label.isHidden = newValue != nil }
    }

    init(_ title: String, face: Face = .paper, arrow: String? = nil) {
        self.face = face
        self.arrow = arrow
        super.init(frame: .zero)
        fill.colors = face.colors
        fill.borderColor = PlayingOnTVView.ink.cgColor
        layer.addSublayer(fill)
        layer.shadowColor = UIColor.black.cgColor
        layer.shadowOpacity = 0.5
        layer.shadowRadius = 0
        layer.shadowOffset = CGSize(width: 0, height: 6)
        layer.borderColor = (face == .item ? UIColor(red: 1, green: 0.82, blue: 0.24, alpha: 1) : .white).cgColor
        label.textColor = face == .item ? .white : PlayingOnTVView.ink
        label.textAlignment = .center
        label.adjustsFontSizeToFitWidth = true
        label.isUserInteractionEnabled = false
        icon.tintColor = PlayingOnTVView.ink
        icon.contentMode = .scaleAspectFit
        addSubview(label)
        addSubview(icon)
        self.title = title
        if let arrow {
            art = UIImage(systemName: "chevron." + arrow, withConfiguration: UIImage.SymbolConfiguration(weight: .black))
        }
        isAccessibilityElement = true
        accessibilityTraits = .button
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        let h = bounds.height
        let round = bounds.width == h && arrow == nil
        let radius = round ? h / 2 : min(22, h * 0.29)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.borderWidth = round ? min(5, h * 0.05) : 0
        layer.cornerRadius = radius
        fill.frame = bounds.insetBy(dx: layer.borderWidth, dy: layer.borderWidth)
        fill.borderWidth = min(6, max(3, h * 0.05))
        fill.cornerRadius = radius - layer.borderWidth
        layer.shadowPath = UIBezierPath(roundedRect: bounds, cornerRadius: radius).cgPath
        CATransaction.commit()
        label.font = GameFonts.display(h * (round ? 0.39 : 0.42))
        label.frame = bounds.insetBy(dx: h * (round ? 0.13 : 0.19), dy: 0).offsetBy(dx: 0, dy: h * 0.05)
        let pad = h * (arrow == nil ? 0.09 : 0.235)
        icon.frame = bounds.insetBy(dx: pad, dy: pad)
        if face == .item {
            icon.clipsToBounds = true
            icon.layer.cornerRadius = icon.bounds.width / 2
        }
    }

    override var isHighlighted: Bool {
        didSet {
            guard isHighlighted != oldValue else { return }
            transform = isHighlighted ? CGAffineTransform(translationX: 0, y: 4) : .identity
            layer.shadowOffset = CGSize(width: 0, height: isHighlighted ? 2 : 6)
        }
    }

    override func accessibilityActivate() -> Bool { sendActions(for: .touchUpInside); return true }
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
