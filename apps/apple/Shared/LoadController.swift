import Foundation
import WebKit

/// What the web view shows (docs/native/offline-updates.md). The game always loads from the device, at one address,
/// from the version `versions` picks. A downloaded version must prove itself: `app.boot` within 10 s, `app.ready` within
/// 60, and no `app.bootFailed` or crash before that, or the one before it loads (`GameVersions.failed` says what becomes of
/// it). While the app is off the screen nothing is held against a version: the clock stands still, and a page the system
/// takes back is loaded again on return. The copy the app shipped with has no clock on it, because there is nothing left to
/// fall back to, unless it runs as a version kept for store builds: then the usual one is. It also decides when to look for a newer version, never during a race.
final class LoadController {
    enum Phase: String { case idle, loading, booting, ready, stopped }

    static let bootTimeout: TimeInterval = 10, readyTimeout: TimeInterval = 60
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

    /// The clock and the timers; the tests put their own here.
    var now: () -> Date = { Date() }
    var later: (TimeInterval, DispatchWorkItem) -> Void = { DispatchQueue.main.asyncAfter(deadline: .now() + $0, execute: $1) }

    var onStart: (() -> Void)?
    /// Nothing will load by itself any more (repeated crashes): the splash offers Reload.
    var onStopped: (() -> Void)?
    var onCommit: (() -> Void)?
    /// The page's screen changed (nil when a new document has not said yet); Game Center follows it.
    var onScreen: ((String?) -> Void)?

    private var watch: DispatchWorkItem?
    /// The app is off the screen, and the page's process ended there.
    private var away = false, endedWhileAway = false
    private var startedAt = Date()
    /// Amendment 4: reloads after crashes, the shipped copy once, then a stop until the app is back in the foreground.
    private var crashLimit = CrashLimit()

    init(config: ShellConfig, bridge: BridgeHost, versions: GameVersions) {
        self.config = config
        self.bridge = bridge
        self.versions = versions
        bridge.onNotice("app.boot") { [weak self] _ in self?.pageBoot() }
        bridge.onNotice("app.bootFailed") { [weak self] a in
            let reason = a.string("reason", max: 40) ?? ""
            self?.bootFailed("app.bootFailed \(reason) \(a.string("detail", max: 400) ?? "")", broken: reason == "module")   // the page's word for a script that failed
        }
        bridge.onNotice("app.ready") { [weak self] _ in self?.pageReady() }
        bridge.onNotice("app.state") { [weak self] a in
            if let s = a.string("screen", max: 60) { self?.screenChanged(s) }
        }
        bridge.onNotice("app.setBackHandling") { _ in }   // Android only; accepted and ignored here
        #if GAME_UPDATES
        registerUpdates()
        #endif
    }

    private var elapsed: String { "\(Int(Date().timeIntervalSince(startedAt) * 1000)) ms" }

    // MARK: loading

    func start(reason: String, shippedOnly: Bool = false, wanted: GameVersion? = nil) {
        let v = shippedOnly || config.startPath != nil ? versions.shipped : wanted ?? versions.pick()
        let changed = phase != .idle && v.sha != versions.running.sha
        versions.loading(v)
        if away { versions.left() }
        endedWhileAway = false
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

    /// Only a version that another can stand in for is on the clock, and only while the player can see it.
    private func expect() {
        watch?.cancel()
        watch = nil
        guard starting, !away, hasOther else { return }
        let (seconds, why) = phase == .loading ? (LoadController.bootTimeout, "no app.boot in 10 s") : (LoadController.readyTimeout, "no app.ready in 60 s")
        let w = DispatchWorkItem { [weak self] in self?.bootFailed(why) }
        watch = w
        later(seconds, w)
    }

    private func bootFailed(_ why: String, broken: Bool = false) {
        watch?.cancel()
        guard starting else { return }
        BKLog.say("load: did not start (\(why)) at \(elapsed)")
        guard hasOther else { return }
        versions.failed(versions.running, why: why, broken: broken)
        start(reason: "the version before it")
    }

    func didCommit() {
        onCommit?()
        lastScreen = nil   // a new document has not said where it is yet
        onScreen?(nil)
        BKLog.say("load: page committed at \(elapsed)")
    }

    func didFailProvisional(_ error: Error) {
        let e = error as NSError
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }   // replaced by another load
        bootFailed("load failed \(e.domain) \(e.code)")
    }

    private func pageBoot() {
        guard phase == .loading else { return }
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
        phase = .ready
        versions.booted(versions.running)
        checkLater(LoadController.settle)
    }

    func webContentCrashed() {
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
        case .bundled: start(reason: "the page keeps crashing", shippedOnly: true)
        case .stop:
            // Even the shipped copy crashed (memory pressure): stop instead of reloading forever.
            watch?.cancel()
            phase = .stopped
            onStart?()   // the splash covers the dead page
            onStopped?()
            BKLog.say("load: stopped after crashes; next start on Reload or when the app comes back to the foreground")
        }
    }

    /// The player pressed Reload on the stopped screen: the crash limit starts over, as after a return to the front.
    func reloadAfterStop() {
        guard crashLimit.stopped else { return }
        crashLimit.reset()
        start(reason: "Reload after repeated crashes")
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
        let wasStopped = crashLimit.stopped
        crashLimit.reset()
        if wasStopped { return start(reason: "foreground after repeated crashes") }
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
    #else
    // MARK: newer versions

    private var checkAt = Date.distantPast
    private var offline = false
    private var nextCheck: DispatchWorkItem?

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

    /// Look for a newer version, quietly, if it is time and nobody is racing.
    private func check() {
        let t = now()
        guard phase == .ready, config.startPath == nil, config.updates, lastScreen != "race", !offline, !versions.isUpdating, t >= checkAt else { return }
        checkAt = t.addingTimeInterval(LoadController.checkEvery)
        versions.update(online: false, progress: { _, _ in }) { [weak self] result in
            guard let self else { return }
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
