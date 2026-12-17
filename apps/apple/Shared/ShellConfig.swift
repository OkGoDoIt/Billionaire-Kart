import Foundation

/// The game's server, and the one origin the game runs from and the bridge answers (docs/native/offline-updates.md).
/// Release builds use only the compiled-in values; the launch-argument overrides exist only in Debug.
struct ShellConfig {
    static let releaseLiveOrigin = "https://billionaire-kart.okgodoit.com"
    static let releaseLiveHost = "billionaire-kart.okgodoit.com"
    static let bundledOrigin = "bkapp://game"
    static let bundledScheme = "bkapp"
    static let bundledHost = "game"

    var liveOrigin = ShellConfig.releaseLiveOrigin
    #if GAME_UPDATES
    /// Debug: look for a newer version of the game.
    var updates = true
    #endif
    /// Debug: a folder on the Mac to run the game from, such as a checkout of the repository: an edit shows on reload.
    var gameDir: String?
    /// Debug: a path to open at start in place of the game.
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
    /// Debug: as if the player's own music were playing, which the Simulator never reports.
    var otherAudio = false
    /// Debug: a stand-in signed-in Game Center player; unlocks, scores, and screens are logged, never sent.
    var fakeGameCenter = false
    #endif
    /// Debug: a folder on the Mac in place of iCloud, for two copies of the app to share a save through.
    var fakeCloud: String?
    var isDebug = false

    var allowedOrigins: [String] {
        [ShellConfig.bundledOrigin]   // the only place a page of the game ever comes from
    }

    func isAllowed(origin: String) -> Bool { allowedOrigins.contains(origin) }

    static func load(arguments: [String] = ProcessInfo.processInfo.arguments) -> ShellConfig {
        var c = ShellConfig()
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
        #if GAME_UPDATES
        if let f = arg("-BKGameUpdates") { c.updates = !["NO", "no", "0", "false"].contains(f) }
        #endif
        if let d = arg("-BKGameDir"), d.hasPrefix("/") { c.gameDir = d }
        if let p = arg("-BKStartPath") {
            if p.range(of: #"^/[A-Za-z0-9._~/?&=%,:+-]{0,300}\z"#, options: .regularExpression) != nil, !p.contains("..") {
                c.startPath = p
            } else {
                BKLog.say("config: ignored -BKStartPath \(p)")
            }
        }
        c.selfTest = arg("-BKSelfTest")
        if let f = arg("-BKFakeCloud"), f.hasPrefix("/") { c.fakeCloud = f }
        c.scriptPath = arg("-BKScript")
        if let f = arg("-BKFakeHaptics") { c.logHaptics = ["YES", "yes", "1", "true"].contains(f) }
        if let f = arg("-BKFakePad"), ["xb", "ps", "nin", "other"].contains(f) { c.pretendPad = f }
        if let f = arg("-BKShowTVScreen") { c.showTVScreen = ["YES", "yes", "1", "true"].contains(f) }
        if let f = arg("-BKOtherAudio") { c.otherAudio = ["YES", "yes", "1", "true"].contains(f) }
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
