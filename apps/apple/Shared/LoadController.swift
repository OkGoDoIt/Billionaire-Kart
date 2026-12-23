import Foundation
import WebKit

/// What the web view shows (docs/native/offline-updates.md). The game always loads from the device, at one address,
/// from the version `versions` picks. A downloaded version must prove itself: `app.boot` within 10 s, `app.ready` within
/// 60, and no `app.bootFailed` or crash before that, or the one before it loads (`GameVersions.failed` says what becomes of
/// it). While the app is off the screen nothing is held against a version: the clock stands still, and a page the system
/// takes back is loaded again on return. The copy the app shipped with has nothing left to fall back to, unless it runs as a
/// version kept for store builds: then the usual one is. If it does not even say `app.boot` in 30 s, or cannot be loaded, the
/// player is told, with Try again (from `app.boot` on, the page says so itself). A page that arrives after that is welcome.
/// It also decides when to look for a newer version: never during a race, and at once when nothing on the device starts.
final class LoadController {
    enum Phase: String { case idle, loading, booting, ready, stopped }

    static let bootTimeout: TimeInterval = 10, readyTimeout: TimeInterval = 60, lastTimeout: TimeInterval = 30
    static let checkEvery: TimeInterval = 600, retryAfter: TimeInterval = 60, settle: TimeInterval = 3
    /// Away this long, and back on a menu: a newer version loads, as at a launch.
    static let longAway: TimeInterval = 600

    let config: ShellConfig
    let bridge: BridgeHost
    let versions: GameVersions
    /// Load the game's address in the web view. The flag: from another version than the page before it, so nothing WebKit
    /// kept of that page may be used again.
    var load: (String, Bool) -> Void = { _, _ in }

    private(set) var phase = Phase.idle
    /// A deep link for the next page (BKShell.launchUrl); cleared once a page that started has it, at `app.ready`.
    var launchUrl: String?
    /// The last `app.state.screen` the page sent.
    private(set) var lastScreen: String?
    private(set) var scanning = false

    /// The permission sheet itself makes the scene inactive. Backgrounding ends capture.
    func allowsCamera(origin: String, mainFrame: Bool, type: WKMediaCaptureType, foreground: Bool) -> Bool {
        foreground && !away && type == .camera && mainFrame && config.isAllowed(origin: origin)
            && lastScreen == "onlineJoin" && scanning
    }

    /// The clock and the timers; the tests put their own here.
    var now: () -> Date = { Date() }
    var later: (TimeInterval, DispatchWorkItem) -> Void = { DispatchQueue.main.asyncAfter(deadline: .now() + $0, execute: $1) }

    var onStart: (() -> Void)?
    /// Nothing will load by itself any more: the splash offers Try again. The flag: it ran and kept crashing, or else it
    /// never loaded.
    var onStopped: ((Bool) -> Void)?
    /// A page is there to be seen.
    var onCommit: (() -> Void)?
    /// Only after the game actually changes language, including a deferred link or a pack fallback.
    var onLanguageChange: (() -> Void)?
    /// The page's screen changed (nil when a new document has not said yet); Game Center follows it.
    var onScreen: ((String?) -> Void)?

    /// Something went wrong here, for the list that reaches the server (ProblemLog).
    var onProblem: ((String, [String: Any]) -> Void)?
    /// The page's process ended, off the screen or not, before anything loads again: the next page is told by then.
    var onPageEnded: ((Bool) -> Void)?

    private var watch: DispatchWorkItem?
    /// The app is off the screen, and the page's process ended there.
    private var away = false, endedWhileAway = false
    private var startedAt = Date()
    /// The only copy did not load, and the player has been told.
    private var gaveUp = false
    /// The only copy does not start, or keeps crashing: only a newer version can help.
    private var stuck = false
    /// Amendment 4: reloads after crashes, the shipped copy once, then a stop until the app is back in the foreground.
    private var crashLimit = CrashLimit()

    init(config: ShellConfig, bridge: BridgeHost, versions: GameVersions) {
        self.config = config
        self.bridge = bridge
        self.versions = versions
        bridge.onNotice("app.boot") { [weak self] _ in self?.pageBoot() }
        bridge.onNotice("app.bootFailed") { [weak self] a in
            let reason = a.string("reason", max: 40) ?? ""
            self?.bootFailed("app.bootFailed \(reason) \(a.string("detail", max: 400) ?? "")", broken: reason == "module", told: true)   // the page's word for a script that failed
        }
        bridge.onNotice("app.ready") { [weak self] a in
            guard let self else { return }
            if GameLanguage.use(a.string("language", max: 100)) { self.onLanguageChange?() }
            self.pageReady()
        }
        bridge.onNotice("app.state") { [weak self] a in
            if let s = a.string("screen", max: 60) {
                self?.scanning = s == "onlineJoin" && a.bool("scanning") == true
                self?.screenChanged(s)
            }
        }
        bridge.onNotice("app.setBackHandling") { _ in }   // Android only; accepted and ignored here
        #if GAME_UPDATES && !LIVE_ONLY   // a store app says nothing of it to the page: in Online it keeps the race version it shipped with
        registerUpdates()
        #endif
    }

    private func problem(_ kind: String, _ message: String) {
        // `build` is the commit, for the server's source maps, and `ran` the version by its own name, which a live update has too
        onProblem?(kind, ["message": message, "copy": versions.onKept ? "kept" : versions.running.downloaded ? "downloaded" : "shipped", "build": versions.commit, "ran": String(versions.running.sha.prefix(40)), "ms": Int(Date().timeIntervalSince(startedAt) * 1000)])
    }

    private var elapsed: String { "\(Int(Date().timeIntervalSince(startedAt) * 1000)) ms" }

    // MARK: loading

    func start(reason: String, shippedOnly: Bool = false, wanted: GameVersion? = nil) {
        // A link can arrive before the new navigation commits. No event should go to the outgoing page.
        bridge.pageChanged()
        let v = shippedOnly || config.startPath != nil ? versions.shipped : wanted ?? versions.pick()
        let changed = phase != .idle && v.sha != versions.running.sha
        if phase != .idle { problem("reloaded", reason) }
        versions.loading(v)
        if away { versions.left() }
        endedWhileAway = false
        gaveUp = false
        stuck = false
        phase = .loading
        startedAt = Date()
        onStart?()
        BKLog.say("load: \(reason): \(v.downloaded ? "downloaded" : "shipped") version \(v.sha.prefix(7))")
        expect()
        bridge.rebuildScripts()
        load(ShellConfig.bundledOrigin + (config.startPath ?? "/"), changed)
    }

    private var starting: Bool { phase == .loading || phase == .booting }

    /// Another version can take the place of the one that is running.
    private var hasOther: Bool { versions.running.downloaded || versions.onKept }

    /// The clock runs only while the player can see the game. The last resort is on it until `app.boot`, the first line of
    /// the page: how long the game itself then takes is never held against it.
    private func expect() {
        watch?.cancel()
        watch = nil
        guard starting, !away, !gaveUp, hasOther || phase == .loading else { return }
        let (seconds, what) = !hasOther ? (LoadController.lastTimeout, "app.boot") : phase == .loading ? (LoadController.bootTimeout, "app.boot") : (LoadController.readyTimeout, "app.ready")
        let why = "no \(what) in \(Int(seconds)) s"
        let w = DispatchWorkItem { [weak self] in self?.bootFailed(why) }
        watch = w
        later(seconds, w)
    }

    /// `told`: the page said so itself, and shows it, with Try again.
    private func bootFailed(_ why: String, broken: Bool = false, told: Bool = false) {
        watch?.cancel()
        guard starting else { return }
        BKLog.say("load: did not start (\(why)) at \(elapsed)")
        problem("start_failed", why)
        guard hasOther else {
            if seekHelp() { return }
            guard !told else { return }
            gaveUp = true
            problem("stopped", why)
            onStart?()   // the splash covers whatever is there
            onStopped?(false)
            return
        }
        versions.failed(versions.running, why: why, broken: broken)
        start(reason: "the version before it")
    }

    func didCommit() {
        onCommit?()
        if gaveUp {   // slow, and here after all
            gaveUp = false
            expect()
        }
        clearScreen()
        BKLog.say("load: page committed at \(elapsed)")
    }

    private func clearScreen() {
        scanning = false
        lastScreen = nil
        onScreen?(nil)
    }

    func didFailProvisional(_ error: Error) {
        let e = error as NSError
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }   // replaced by another load
        if e.domain == WKErrorDomain && e.code == WKError.Code.webContentProcessTerminated.rawValue { return }   // `webContentCrashed` loads it again
        bootFailed("load failed \(e.domain) \(e.code)")
    }

    private func pageBoot() {
        guard phase == .loading else { return }
        if gaveUp { onCommit?() }
        gaveUp = false
        stuck = false
        phase = .booting
        expect()
    }

    private func pageReady() {
        BKLog.say("load: app.ready at \(elapsed)")
        if launchUrl != nil {
            launchUrl = nil
            bridge.rebuildScripts()   // at once: a reload the page starts next must not open the link again
        }
        // WebKit lets a page ask for motion only under the player's finger, and counts a message from the app as that: from
        // here the page has its motion sensors without waiting for a tap. (An older page does not know the event.)
        bridge.send(event: "motion.ask")
        guard phase != .ready else { return }   // the page reloaded itself
        watch?.cancel()
        stuck = false
        phase = .ready
        versions.booted(versions.running)
        checkLater(LoadController.settle)
    }

    func webContentCrashed() {
        // While in the background a replacement page can be minutes away. Keep links until its app.hello.
        bridge.pageChanged()
        onPageEnded?(away)
        clearScreen()   // the replacement page may not arrive until the player returns or retries
        if away {
            // the system takes memory back from apps nobody is looking at: the page loads again on return
            endedWhileAway = true
            return BKLog.say("load: web content process ended while the app was away")
        }
        if starting && hasOther { return bootFailed("the web content process ended") }
        let step = crashLimit.crashed(at: now())
        BKLog.say("load: web content process ended (\(crashLimit.recent.count) in a minute)")
        switch step {
        case .reload: start(reason: "web content crash")
        case .bundled:
            versions.keptCrashing(versions.running)
            start(reason: "the page keeps crashing", shippedOnly: true)
        case .stop:
            // Even the shipped copy crashed (memory pressure): stop instead of reloading forever.
            watch?.cancel()
            phase = .stopped
            problem("stopped", "the page kept ending")
            if seekHelp() { return }
            onStart?()   // the splash covers the dead page
            onStopped?(true)
            BKLog.say("load: stopped after crashes; next start on Reload or when the app comes back to the foreground")
        }
    }

    /// The player pressed Try again on the stopped screen: the crash limit starts over, as after a return to the front.
    func reloadAfterStop() {
        guard crashLimit.stopped || gaveUp else { return }
        crashLimit.reset()
        away = false   // somebody pressed it
        start(reason: "Try again")
    }

    /// The app left the screen. If it is closed from there, that says nothing about the version that was loading.
    func wentToBackground() {
        guard !away else { return }
        away = true
        if starting { versions.left() }
        expect()
    }

    func cameToForeground(after time: TimeInterval) {
        let wasAway = away   // (the first scene comes to the front without having been away)
        away = false
        let wasStopped = crashLimit.stopped || gaveUp
        crashLimit.reset()
        if wasStopped { return start(reason: "foreground after it had stopped") }
        if endedWhileAway { return start(reason: "the page ended while the app was away") }
        if wasAway && starting {
            versions.loading(versions.running)
            expect()
        }
        if time >= LoadController.longAway, onMenu, versions.pick().sha != versions.running.sha { return start(reason: "back after a while") }
        check()
    }

    private var onMenu: Bool { phase == .ready && (lastScreen == "title" || lastScreen == "main") }

    func networkChanged(satisfied: Bool, metered: Bool) {
        #if GAME_UPDATES
        versions.metered = metered
        if satisfied && offline { checkAt = .distantPast }
        offline = !satisfied
        if satisfied { check() }
        #endif
    }

    private func screenChanged(_ screen: String) {
        let was = lastScreen
        lastScreen = screen
        onScreen?(screen)
        #if GAME_UPDATES
        if screen == "race" { if versions.stop() { checkAt = .distantPast } } else if was == "race" { check() }
        #endif
        if screen != "race" { check() }
    }

    #if !GAME_UPDATES
    private func check() {}
    private func checkLater(_ seconds: TimeInterval) {}
    private func seekHelp() -> Bool { false }
    #else
    // MARK: newer versions

    private var checkAt = Date.distantPast
    private var offline = false
    private var nextCheck: DispatchWorkItem?

    #if !LIVE_ONLY
    private func registerUpdates() {
        bridge.addCaps(["updates", "updates.kept"])
        bridge.onRequest("update.get", cap: "updates") { [weak self] a, reply in
            guard let self else { return }
            guard let kept = GameVersions.keptRace(a) else { return reply(.failure(.invalid("update.get"))) }
            var told = Date.distantPast
            self.versions.update(online: true, kept: kept.isEmpty ? nil : kept, progress: { [weak self] done, total in
                guard done == total || Date().timeIntervalSince(told) >= 0.1 else { return }
                told = Date()
                self?.bridge.send(event: "update.progress", data: ["done": done, "total": total])
            }, done: { reply(.success(["result": $0])) })
        }
        bridge.onNotice("update.use", cap: "updates") { [weak self] a in
            guard let self else { return }
            var link: String?
            if a["url"] != nil {
                guard let s = a.string("url", max: 60_000), let ok = LinkRouter(liveOrigin: self.config.liveOrigin).fromPage(s) else {
                    return BKLog.say("load: update.use with a url that is not a game link, ignored")
                }
                link = ok
            }
            let v = self.versions.wanted()   // the one that is ready, or, on a kept version, the usual one
            guard v.sha != self.versions.running.sha else { return BKLog.say("load: update.use: no other version is ready") }
            if let link { self.launchUrl = link }
            self.crashLimit.reset()
            self.start(reason: "asked for", wanted: v)
        }
    }
    #endif

    private func startNewer() -> Bool {
        guard versions.pick().sha != versions.running.sha else { return false }
        crashLimit.reset()
        start(reason: "a newer version, as this one does not start")
        return true
    }

    /// Nothing on the device starts. A newer version loads if it has come meanwhile (true), and else as soon as it is here: it
    /// is looked for at once, whatever the connection costs.
    private func seekHelp() -> Bool {
        if startNewer() { return true }
        stuck = true
        versions.metered = false
        checkAt = .distantPast
        check()
        return false
    }

    /// Look for a newer version, quietly, if it is time and nobody is racing.
    private func check() {
        let t = now()
        guard phase == .ready || stuck, config.startPath == nil, config.updates, lastScreen != "race", !offline, !versions.isUpdating, t >= checkAt else { return }
        checkAt = t.addingTimeInterval(LoadController.checkEvery)
        versions.update(online: false, progress: { _, _ in }) { [weak self] result in
            guard let self else { return }
            if self.stuck, self.startNewer() { return }
            if result == "failed", self.checkAt != .distantPast { self.checkAt = self.now().addingTimeInterval(LoadController.retryAfter) }
            self.checkLater(max(1, self.checkAt.timeIntervalSince(self.now())))
        }
    }

    private func checkLater(_ seconds: TimeInterval) {
        nextCheck?.cancel()
        let w = DispatchWorkItem { [weak self] in self?.check() }
        nextCheck = w
        later(seconds, w)
    }
    #endif
}
