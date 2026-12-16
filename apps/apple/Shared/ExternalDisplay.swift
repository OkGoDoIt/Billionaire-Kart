import UIKit
import WebKit
import CoreText

// Play on TV (architecture 3.6.14, 9.2): a TV or monitor on a cable or AirPlay. The one web view moves into the
// external display's window when the page asks (`display.use`), the phone shows a native screen with Pause and Play
// here, and the page hears what is attached (`display.changed`).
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
        bridge.addCaps([cap])
        bridge.onNotice("display.use", cap: cap) { [weak d] a in
            guard let t = DisplayReport.target(a) else { return BKLog.say("display: display.use with bad arguments, dropped") }
            d?.use(external: t == "external")
        }
        #if DEBUG
        // Debug only, never announced: press the phone screen's buttons from a test script (no finger in the Simulator).
        bridge.onNotice("debug.tvButton") { [weak d] a in
            switch a.string("name", max: 20) {
            case "pause": d?.pausePressed()
            case "here": d?.playHerePressed()
            default: break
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
            wantsExternal = false
            reg.isEnabled = false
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
            guard report.external != nil else { return BKLog.say("display: display.use external, but no display is attached") }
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
            }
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
        guard report != lastSent else { return }   // the scene reports its geometry several times while it settles
        lastSent = report
        bridge?.send(event: "display.changed", data: report.data)
        let e = report.external.map { "\($0.w)x\($0.h)@\($0.hz)" } ?? "none"
        BKLog.say("display: display.changed external \(e), using \(report.usingExternal ? "external" : "device")")
    }

    /// A new page: it learns the display state once it says hello.
    func pageChanged() {
        lastSent = report
        bridge?.send(event: "display.changed", data: report.data)
    }

    // MARK: the phone screen

    private func showRemote(_ on: Bool, in host: UIViewController) {
        if on {
            let v = remote ?? PlayingOnTVView(fontsRoot: fontsRoot)
            v.onPause = { [weak self] in self?.pausePressed() }
            v.onPlayHere = { [weak self] in self?.playHerePressed() }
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

    private func pausePressed() {
        BKLog.say("display: \(PlayingOnTVView.backLabel(screen: screen) ?? "hidden") pressed (app.back)")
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

/// "Playing on the TV" with Pause and Play here, in the game's own colours and type (styles/main.css, styles/menu.css:
/// night #0b1026, ink #12142b, Luckiest Guy for headings and buttons, white-to-#e8ecf7 buttons with an ink border and a
/// solid shadow below).
final class PlayingOnTVView: UIView {
    static let night = UIColor(red: 0x0b / 255.0, green: 0x10 / 255.0, blue: 0x26 / 255.0, alpha: 1)
    static let ink = UIColor(red: 0x12 / 255.0, green: 0x14 / 255.0, blue: 0x2b / 255.0, alpha: 1)

    var onPause: (() -> Void)?
    var onPlayHere: (() -> Void)?

    private let heading = UILabel()
    private let outline = UILabel()
    private let pause: GameButton
    private let playHere: GameButton
    private let stack = UIStackView()

    init(fontsRoot: URL) {
        GameFonts.register(from: fontsRoot)
        pause = GameButton(title: "Pause", size: 34)
        playHere = GameButton(title: "Play here", size: 26)
        super.init(frame: .zero)
        backgroundColor = PlayingOnTVView.night

        let shadow = NSShadow()
        shadow.shadowColor = UIColor.black.withAlphaComponent(0.38)
        shadow.shadowOffset = CGSize(width: 0, height: 5)
        shadow.shadowBlurRadius = 0
        // The game's headings paint an ink stroke under a white fill (paint-order: stroke fill): an outline-only
        // copy of the text sits behind the white one, so the stroke never draws over the letters.
        let title = "Playing on the TV"
        heading.attributedText = NSAttributedString(string: title, attributes: [
            .font: GameFonts.display(44), .foregroundColor: UIColor.white, .kern: 1.2,
        ])
        outline.attributedText = NSAttributedString(string: title, attributes: [
            .font: GameFonts.display(44), .foregroundColor: UIColor.clear, .kern: 1.2,
            .strokeColor: PlayingOnTVView.ink, .strokeWidth: 16, .shadow: shadow,
        ])
        for l in [outline, heading] {
            l.textAlignment = .center
            l.numberOfLines = 0
        }
        heading.accessibilityTraits = .header
        outline.isAccessibilityElement = false
        outline.translatesAutoresizingMaskIntoConstraints = false

        pause.addTarget(self, action: #selector(pauseTapped), for: .touchUpInside)
        playHere.addTarget(self, action: #selector(playHereTapped), for: .touchUpInside)

        stack.axis = .vertical
        stack.alignment = .fill
        stack.spacing = 22
        stack.addArrangedSubview(heading)
        stack.setCustomSpacing(40, after: heading)
        stack.addArrangedSubview(pause)
        stack.addArrangedSubview(playHere)
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        insertSubview(outline, belowSubview: stack)
        let guide = safeAreaLayoutGuide
        let wide = stack.widthAnchor.constraint(equalToConstant: 360)
        wide.priority = .defaultHigh
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: guide.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: guide.centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: guide.leadingAnchor, constant: 28),
            stack.topAnchor.constraint(greaterThanOrEqualTo: guide.topAnchor, constant: 16),
            wide,
            outline.leadingAnchor.constraint(equalTo: heading.leadingAnchor),
            outline.trailingAnchor.constraint(equalTo: heading.trailingAnchor),
            outline.topAnchor.constraint(equalTo: heading.topAnchor),
            outline.bottomAnchor.constraint(equalTo: heading.bottomAnchor),
            pause.heightAnchor.constraint(equalToConstant: 92),
            playHere.heightAnchor.constraint(equalToConstant: 72),
        ])
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    /// What the game's Escape (app.back) does on this screen, as the button's words: pause a race, resume from the
    /// pause card (a local race's or an online one's), go back in the menus. Nil hides it: the title and the results
    /// have no Back, and a new page has not said where it is.
    static func backLabel(screen: String?) -> String? {
        switch screen {
        case "race": return "Pause"
        case "pause", "onlinePause": return "Resume"
        case nil, "title", "results", "cupResults", "onlineResults": return nil
        default: return "Back"
        }
    }

    func show(screen: String?) {
        if let label = PlayingOnTVView.backLabel(screen: screen) {
            pause.title = label
            pause.isHidden = false
        } else {
            pause.isHidden = true
        }
    }

    @objc private func pauseTapped() { onPause?() }
    @objc private func playHereTapped() { onPlayHere?() }
}

/// A button like the game's `.btn`: ink label in Luckiest Guy on a white-to-#e8ecf7 face, ink border, round corners,
/// a solid shadow below that it presses into.
final class GameButton: UIControl {
    private let label = UILabel()
    private let face = CAGradientLayer()
    private let radius: CGFloat = 22

    var title: String {
        get { label.text ?? "" }
        set {
            label.text = newValue
            accessibilityLabel = newValue
        }
    }

    init(title: String, size: CGFloat) {
        super.init(frame: .zero)
        face.colors = [UIColor.white.cgColor, UIColor(red: 0xe8 / 255.0, green: 0xec / 255.0, blue: 0xf7 / 255.0, alpha: 1).cgColor]
        face.cornerRadius = radius
        face.borderWidth = 4
        face.borderColor = PlayingOnTVView.ink.cgColor
        layer.addSublayer(face)
        layer.shadowColor = UIColor.black.cgColor
        layer.shadowOpacity = 0.42
        layer.shadowRadius = 0
        layer.shadowOffset = CGSize(width: 0, height: 7)
        label.text = title
        label.font = GameFonts.display(size)
        label.textColor = PlayingOnTVView.ink
        label.textAlignment = .center
        label.isUserInteractionEnabled = false
        label.translatesAutoresizingMaskIntoConstraints = false
        addSubview(label)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: centerXAnchor),
            // Luckiest Guy sits high in its line box; the game pads its buttons more on top (menu.css .btn)
            label.centerYAnchor.constraint(equalTo: centerYAnchor, constant: 3),
            label.leadingAnchor.constraint(greaterThanOrEqualTo: leadingAnchor, constant: 16),
        ])
        isAccessibilityElement = true
        accessibilityLabel = title
        accessibilityTraits = .button
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        face.frame = bounds
        layer.shadowPath = UIBezierPath(roundedRect: bounds, cornerRadius: radius).cgPath
        CATransaction.commit()
    }

    override var isHighlighted: Bool {
        didSet {
            transform = isHighlighted ? CGAffineTransform(translationX: 0, y: 5) : .identity
            layer.shadowOffset = CGSize(width: 0, height: isHighlighted ? 2 : 7)
        }
    }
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
