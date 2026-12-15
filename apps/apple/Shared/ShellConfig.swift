import Foundation

/// Where the game comes from and which origins the bridge answers (architecture 3.4, 5.2, 10.1).
/// Release builds use only the compiled-in values and Info.plist; the launch-argument overrides exist only in Debug.
struct ShellConfig {
    enum StartMode: String { case live, bundled }

    static let releaseLiveOrigin = "https://billionaire-kart.okgodoit.com"
    static let releaseLiveHost = "billionaire-kart.okgodoit.com"
    static let bundledOrigin = "bkapp://game"
    static let bundledScheme = "bkapp"
    static let bundledHost = "game"

    var liveOrigin = ShellConfig.releaseLiveOrigin
    var startMode = StartMode.bundled
    var forceBundled = false
    /// Debug: a path to load at start with the load watchdog off (on the bundled origin when `forceBundled`).
    var startPath: String?
    /// Debug: "foreign-origin" loads a page on an origin the bridge must refuse.
    var selfTest: String?
    /// Debug: a JavaScript file on the Mac, run in every main-frame page after it finishes loading (test driving).
    var scriptPath: String?
    #if DEBUG
    /// Debug: announce `haptics` where the hardware has none (Simulator) and log each effect instead of playing it.
    var logHaptics = false
    /// Debug: a pretend controller of this family ("xb", "ps", "nin", "other") in the pad slot table; rumble is logged.
    var pretendPad: String?
    /// Debug: show the Play on TV phone screen at launch, with no display attached, to look at it.
    var showTVScreen = false
    /// Debug: a stand-in signed-in Game Center player; unlocks, scores, and screens are logged, never sent.
    var fakeGameCenter = false
    #endif
    var isDebug = false

    var allowedOrigins: [String] {
        var list = [ShellConfig.releaseLiveOrigin, ShellConfig.bundledOrigin]
        if liveOrigin != ShellConfig.releaseLiveOrigin { list.append(liveOrigin) }
        return list
    }

    func isAllowed(origin: String) -> Bool { allowedOrigins.contains(origin) }

    static func load(info: [String: Any] = Bundle.main.infoDictionary ?? [:],
                     arguments: [String] = ProcessInfo.processInfo.arguments) -> ShellConfig {
        var c = ShellConfig()
        if let m = info["BKStartMode"] as? String, let mode = StartMode(rawValue: m) { c.startMode = mode }
        #if DEBUG
        c.isDebug = true
        func arg(_ name: String) -> String? {
            guard let i = arguments.firstIndex(of: name), i + 1 < arguments.count else { return nil }
            return arguments[i + 1]
        }
        if let url = arg("-BKLiveURL") {
            if url.range(of: #"^http://localhost:\d{2,5}\z"#, options: .regularExpression) != nil {
                c.liveOrigin = url
            } else {
                BKLog.say("config: ignored -BKLiveURL \(url) (must be http://localhost:<port>)")
            }
        }
        if let f = arg("-BKForceBundled") { c.forceBundled = ["YES", "yes", "1", "true"].contains(f) }
        if let p = arg("-BKStartPath") {
            if p.range(of: #"^/[A-Za-z0-9._~/?&=%,:+-]{0,300}\z"#, options: .regularExpression) != nil, !p.contains("..") {
                c.startPath = p
            } else {
                BKLog.say("config: ignored -BKStartPath \(p)")
            }
        }
        if let m = arg("-BKStartMode"), let mode = StartMode(rawValue: m) { c.startMode = mode }
        c.selfTest = arg("-BKSelfTest")
        c.scriptPath = arg("-BKScript")
        if let f = arg("-BKFakeHaptics") { c.logHaptics = ["YES", "yes", "1", "true"].contains(f) }
        if let f = arg("-BKFakePad"), ["xb", "ps", "nin", "other"].contains(f) { c.pretendPad = f }
        if let f = arg("-BKShowTVScreen") { c.showTVScreen = ["YES", "yes", "1", "true"].contains(f) }
        if let f = arg("-BKFakeGameCenter") { c.fakeGameCenter = ["YES", "yes", "1", "true"].contains(f) }
        #endif
        return c
    }

    /// "scheme://host[:port]" for an http(s) or bkapp URL; nil for anything else.
    static func origin(of url: URL) -> String? {
        guard let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased() else { return nil }
        if let port = url.port { return "\(scheme)://\(host):\(port)" }
        return "\(scheme)://\(host)"
    }
}
