import Foundation
import WebKit

/// Live or bundled (architecture 5.2). Every launch, and every restart after a web content crash, runs START once:
/// debug start path → that page, watchdog off; forced bundled → BUNDLED; bundled start mode (unless the launch link
/// is a room, a challenge, or ?go=online) → BUNDLED; no network → BUNDLED; probe `<liveOrigin>/version.txt` (3 s) →
/// live load, watched: provisional failure, no commit in 8 s, no `app.boot` 5 s after commit, or `app.bootFailed` before
/// `app.ready` → BUNDLED. BUNDLED is final for the attempt, so the shell never loops. Loads the page starts itself
/// (reloads, links) are not watched.
final class LoadController {
    enum Phase: String { case idle, probing, liveLoading, live, bundled, debug }

    static let probeTimeout: TimeInterval = 3
    static let commitTimeout: TimeInterval = 8
    static let bootTimeout: TimeInterval = 5
    static let backoff: [TimeInterval] = [60, 300, 900]
    /// The network coming back skips the wait above once, and never sooner than this after the last time it did.
    static let networkSkipGap: TimeInterval = 10

    let config: ShellConfig
    let bridge: BridgeHost
    weak var webView: WKWebView?

    private(set) var phase = Phase.idle
    /// A deep link that started this load (BKShell.launchUrl); cleared once a page that will stay has it: at
    /// app.hello, or at app.ready for a watched live load (which may still fall back to the bundled copy).
    var launchUrl: String?
    private(set) var liveAvailable = false
    /// The last `app.state.screen` the page sent.
    private(set) var lastScreen: String?
    /// From NWPathMonitor; nil until the first answer.
    private(set) var networkSatisfied: Bool?

    /// The live check (`probe`); the tests put a stand-in here.
    var probeLive: (String, @escaping (Bool, String) -> Void) -> Void = LoadController.probe
    /// The clock and the timer behind the waits between checks; the tests put their own here.
    var now: () -> Date = { Date() }
    var later: (TimeInterval, @escaping () -> Void) -> Void = { seconds, fn in
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: fn)
    }

    var onStart: (() -> Void)?
    /// Nothing will load by itself any more (repeated crashes): the splash offers Reload.
    var onStopped: (() -> Void)?
    var onCommit: (() -> Void)?
    /// The page's screen changed (nil when a new document has not said yet); Game Center follows it.
    var onScreen: ((String?) -> Void)?

    private var attempt = 0
    private var watched: WKNavigation?
    private var committed = false
    private var sawBoot = false
    private var timer: DispatchWorkItem?
    private var startedAt = Date()
    private var probeFailures = 0
    private var nextTriggerProbe = Date.distantPast
    /// The network came back after being gone: the next check does not wait for `nextTriggerProbe`.
    private var networkIsBack = false
    private var nextNetworkSkip = Date.distantPast
    private var bundledProbeDone = false
    /// Amendment 4: reloads after crashes, the bundled copy once, then a stop until the app is back in the foreground.
    private var crashLimit = CrashLimit()
    /// What to load when the check of a nav.goLive (or of a warm link going live) answers; nil while none runs. A link
    /// that arrives meanwhile takes its place: the player's last tap is the one that counts.
    private struct GoLive {
        let path: String
        let link: String?
        /// Runs when the live copy is not loaded after all.
        let otherwise: () -> Void
    }
    private var goingLive: GoLive?
    /// Amendment 3: after a live load failed although its probe passed, the live copy is checked again 1, 5, and 15
    /// minutes later; the count starts over when a live page says app.ready.
    private var recheck: DispatchWorkItem?
    private var rechecksDone = 0
    /// A check fell due while the page was not on the title or main menu; it runs when the page gets there.
    private var recheckWaiting = false
    /// The same for a check that the network or the foreground asked for: its trigger, or nil.
    private var triggerWaiting: String?

    init(config: ShellConfig, bridge: BridgeHost) {
        self.config = config
        self.bridge = bridge
        bridge.onNotice("app.boot") { [weak self] _ in self?.pageBoot() }
        bridge.onNotice("app.bootFailed") { [weak self] a in
            let reason = a.string("reason", max: 40) ?? "?"
            self?.pageBootFailed(reason)
        }
        bridge.onNotice("app.ready") { [weak self] _ in self?.pageReady() }
        bridge.onNotice("app.state") { [weak self] a in
            if let s = a.string("screen", max: 60) { self?.screenChanged(s) }
        }
        bridge.onNotice("app.setBackHandling") { _ in }   // Android only; accepted and ignored here
        bridge.addCaps(["live", "liveLink"])
        bridge.onNotice("nav.goLive", cap: "live") { [weak self] a in
            guard let self, let then = a.string("then", max: 10), then == "title" || then == "online" else { return }
            // Amendment 11: a game link the bundled page could not follow, checked as a link from outside.
            var link: String?
            if a["url"] != nil {
                guard let s = a.string("url", max: 60_000), let ok = LinkRouter(liveOrigin: self.config.liveOrigin).fromPage(s) else {
                    return BKLog.say("load: nav.goLive with a url that is not a game link, ignored")
                }
                link = ok
            }
            self.goLive(then: then, link: link)
        }
        bridge.onHello = { [weak self] in
            guard let self, self.phase != .liveLoading else { return }
            self.launchUrlDelivered()
        }
    }

    private var elapsed: String { "\(Int(Date().timeIntervalSince(startedAt) * 1000)) ms" }

    // MARK: START

    /// `bundledAfterCrashes`: the crash limit says the bundled copy, once (amendment 4).
    func start(reason: String, bundledAfterCrashes: Bool = false) {
        attempt += 1
        cancelTimer()
        watched = nil
        phase = .idle
        startedAt = Date()
        // Every attempt starts from a fresh probe: the bundled page re-probes after app.ready.
        liveAvailable = false
        bundledProbeDone = false
        goingLive = nil
        cancelRechecks()
        onStart?()
        BKLog.say("load: start (\(reason)); start mode \(config.startMode.rawValue), live origin \(config.liveOrigin)")
        if let path = config.startPath {
            let base = config.forceBundled ? ShellConfig.bundledOrigin : config.liveOrigin
            phase = .debug
            BKLog.say("load: debug start path \(base)\(path), watchdog off")
            load(base + path)
            return
        }
        if config.forceBundled { return toBundled("forced bundled") }
        if bundledAfterCrashes { return toBundled("\(crashLimit.recent.count) crashes in a minute") }
        if config.startMode == .bundled && !LinkRouter.needsLive(launchUrl) { return toBundled("start mode bundled") }
        if networkSatisfied == false { return toBundled("no network") }
        phase = .probing
        let a = attempt
        probeLive(config.liveOrigin) { [weak self] ok, why in
            guard let self, a == self.attempt, self.phase == .probing else { return }
            if ok { self.loadLive(path: "/") } else { self.toBundled("probe failed: \(why)") }
        }
    }

    private func loadLive(path: String) {
        phase = .liveLoading
        committed = false
        sawBoot = false
        BKLog.say("load: live \(config.liveOrigin)\(path) (\(elapsed))")
        load(config.liveOrigin + path)
        arm(LoadController.commitTimeout) { [weak self] in
            guard let self, self.phase == .liveLoading, !self.committed else { return }
            self.webView?.stopLoading()
            self.toBundled("not committed in 8 s")
        }
    }

    private func toBundled(_ reason: String) {
        guard phase != .bundled else { return }   // BUNDLED is final for this attempt
        cancelTimer()
        let liveFailed = phase == .liveLoading
        phase = .bundled
        if liveFailed {
            // The probe said yes but the live copy did not load: the bundled page starts with liveAvailable false,
            // and the live copy is checked again on the 1, 5, 15 minute schedule (not at once).
            liveAvailable = false
            bundledProbeDone = true
            scheduleRecheck()
        }
        BKLog.say("load: BUNDLED (\(reason)) at \(elapsed)")
        load(ShellConfig.bundledOrigin + "/")
    }

    private func load(_ string: String) {
        guard let wv = webView, let url = URL(string: string) else { return }
        bridge.rebuildScripts()
        watched = wv.load(URLRequest(url: url, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 30))
    }

    // MARK: navigation callbacks (from the web view's navigation delegate)

    func didCommit(_ navigation: WKNavigation?) {
        onCommit?()
        lastScreen = nil   // a new document has not said where it is yet
        onScreen?(nil)
        guard navigation === watched else { return }
        committed = true
        BKLog.say("load: \(phase.rawValue) page committed at \(elapsed)")
        guard phase == .liveLoading else { return }
        cancelTimer()
        if !sawBoot {
            arm(LoadController.bootTimeout) { [weak self] in
                guard let self, self.phase == .liveLoading, !self.sawBoot else { return }
                self.toBundled("no app.boot within 5 s of commit")
            }
        }
    }

    func didFailProvisional(_ navigation: WKNavigation?, error: Error) {
        let e = error as NSError
        guard navigation === watched else { return }
        if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        BKLog.say("load: \(phase.rawValue) load failed (\(e.domain) \(e.code)) at \(elapsed)")
        if phase == .liveLoading { toBundled("provisional failure \(e.code)") }
    }

    /// Main-frame HTTP status; returns false to cancel the response. A watched live load that gets a server error
    /// falls back to the bundled copy. Later, a load the live page started itself (its own location.reload() during a
    /// deploy or an outage) would show the server's error page, which an app with no address bar or reload button
    /// cannot leave: it starts over instead, which checks the live copy and falls back to the bundled one.
    func allowMainFrameResponse(status: Int) -> Bool {
        guard status >= 500 else { return true }
        if phase == .liveLoading, !committed {
            DispatchQueue.main.async { self.toBundled("HTTP \(status)") }
            return false
        }
        if phase == .live {
            DispatchQueue.main.async { self.start(reason: "live page answered HTTP \(status)") }
            return false
        }
        return true
    }

    func webContentCrashed() {
        let step = crashLimit.crashed(at: Date())
        BKLog.say("load: web content process ended (\(crashLimit.recent.count) in a minute)")
        switch step {
        case .reload:
            start(reason: "web content crash")
        case .bundled:
            start(reason: "web content crash", bundledAfterCrashes: true)
        case .stop:
            // Even the bundled copy crashed (memory pressure, a bad bundle): stop instead of reloading forever.
            attempt += 1
            cancelTimer()
            cancelRechecks()
            watched = nil
            phase = .idle
            onStart?()   // the splash covers the dead page
            onStopped?()
            BKLog.say("load: stopped after crashes; next start on Reload or when the app comes back to the foreground")
        }
    }

    // MARK: page messages

    private func pageBoot() {
        guard phase == .liveLoading, !sawBoot else { return }
        sawBoot = true
        cancelTimer()
        BKLog.say("load: app.boot at \(elapsed)")
    }

    private func pageBootFailed(_ reason: String) {
        BKLog.say("load: app.bootFailed (\(reason)) in phase \(phase.rawValue)")
        if phase == .liveLoading { toBundled("app.bootFailed \(reason)") }
    }

    private func pageReady() {
        BKLog.say("load: app.ready (\(phase.rawValue)) at \(elapsed)")
        if phase == .liveLoading {
            cancelTimer()
            phase = .live
            cancelRechecks()
            probeFailures = 0
            nextTriggerProbe = .distantPast
            launchUrlDelivered()
        } else if phase == .bundled, config.startMode == .bundled, !bundledProbeDone {
            bundledProbeDone = true
            // Whatever the screen is: a launch link has already moved the page off the menu by now, and the check only
            // tells the page whether Online is there.
            runProbe(trigger: "bundled page ready")
        }
    }

    // MARK: back to live

    private func launchUrlDelivered() {
        guard launchUrl != nil else { return }
        launchUrl = nil
        bridge.rebuildScripts()
    }

    /// Bundled page on the title or main menu (or one that has not said where it is): never mid-race (5.2).
    private var bundledOnMenu: Bool {
        guard phase == .bundled else { return false }
        if let s = lastScreen, s != "title", s != "main" { return false }
        return true
    }

    /// Where a link from outside and the checks for the live copy may run: the menu, and "Can't reach the online
    /// server". The page shows that screen only for a link it could not follow, never over a race, its results, or a
    /// room, and a player who opens the link again there is trying again.
    private var bundledMayCheck: Bool { bundledOnMenu || (phase == .bundled && lastScreen == "linkUnreachable") }

    /// `nav.goLive` (3.6.2): honoured only from a bundled page on the title or main menu, one check at a time. With
    /// `link` (amendment 11, already checked by `LinkRouter.fromPage`) the live copy loads `/` with it as
    /// `BKShell.launchUrl`, and a check that is already running takes the link on.
    func goLive(then: String, link: String? = nil) {
        guard bundledOnMenu, goingLive == nil || link != nil else {
            BKLog.say("load: nav.goLive \(then) ignored (\(phase.rawValue), screen \(lastScreen ?? "none"))")
            return
        }
        BKLog.say("load: nav.goLive \(then)\(link == nil ? "" : " with a link")")
        if let link { return tryLive(GoLive(path: "/", link: link, otherwise: {})) }
        tryLive(GoLive(path: then == "online" ? "/?go=online" : "/", link: nil, otherwise: {}))
    }

    /// A warm room, challenge, or `?go=online` link while the bundled copy is on a screen `bundledMayCheck` allows: probe, then
    /// load live `/` with the link as `BKShell.launchUrl`, as a cold launch with that link would (5.2 step 1, 5.6). Returns false
    /// when the link should go to the current page as `link.open` now; `otherwise` runs when the live copy is not
    /// loaded after all (the probe failed, or the page left the menu while it ran).
    func goLive(link: String, otherwise: @escaping () -> Void) -> Bool {
        guard bundledMayCheck else { return false }
        BKLog.say("load: warm link on the bundled copy; trying live")
        tryLive(GoLive(path: "/", link: link, otherwise: otherwise))
        return true
    }

    /// Probe, then load the live copy, only if the bundled page is still on the title or main menu when the answer
    /// comes (the probe can take 3 s, and the player may have started a race meanwhile: never reload mid-race, 5.2).
    private func tryLive(_ target: GoLive) {
        let checking = goingLive != nil
        goingLive = target
        if checking { return BKLog.say("load: a check is running; it takes the newer link") }
        let a = attempt
        probeLive(config.liveOrigin) { [weak self] ok, why in
            guard let self, a == self.attempt, let target = self.goingLive else { return }
            self.goingLive = nil
            guard self.phase == .bundled else { return }
            guard ok else {
                BKLog.say("load: live probe failed (\(why))")
                self.setLiveAvailable(false)
                return target.otherwise()
            }
            self.probeFailures = 0
            guard target.link == nil ? self.bundledOnMenu : self.bundledMayCheck else {
                BKLog.say("load: live is up but the page left the menu (screen \(self.lastScreen ?? "none")); staying")
                self.setLiveAvailable(true)
                return target.otherwise()
            }
            if let link = target.link { self.launchUrl = link }
            self.loadLive(path: target.path)
        }
    }

    func networkChanged(satisfied: Bool) {
        let was = networkSatisfied
        networkSatisfied = satisfied
        networkIsBack = satisfied && (networkIsBack || was == false)
        guard satisfied && was == false else { return }
        probeForLive(trigger: "network back")
    }

    /// The player pressed Reload on the stopped screen: the crash limit starts over, as after a return to the front.
    func reloadAfterStop() {
        guard crashLimit.stopped else { return }
        crashLimit.reset()
        start(reason: "Reload after repeated crashes")
    }

    func cameToForeground(after away: TimeInterval) {
        // Back in the foreground: the crash limit starts over (amendment 4).
        let wasStopped = crashLimit.stopped
        crashLimit.reset()
        if wasStopped { return start(reason: "foreground after repeated crashes") }
        if away >= 60 { probeForLive(trigger: "foreground after \(Int(away)) s") }
    }

    /// Bundled pages only, never mid-race: away from the title and main menu it waits until the page is back there.
    func probeForLive(trigger: String) {
        guard phase == .bundled else { return }
        guard bundledMayCheck else { triggerWaiting = trigger; return }
        let t = now()
        if t < nextTriggerProbe {
            guard networkIsBack else { return }
            let gap = nextNetworkSkip.timeIntervalSince(t)
            if gap > 0 {   // the network is flapping: check once, when the gap is over
                return later(gap) { [weak self] in
                    guard let self, self.networkIsBack else { return }
                    self.probeForLive(trigger: trigger)
                }
            }
            nextNetworkSkip = t.addingTimeInterval(LoadController.networkSkipGap)
        }
        runProbe(trigger: trigger)
    }

    private func runProbe(trigger: String) {
        triggerWaiting = nil
        networkIsBack = false
        let a = attempt
        probeLive(config.liveOrigin) { [weak self] ok, why in
            guard let self, a == self.attempt, self.phase == .bundled else { return }
            BKLog.say("load: probe (\(trigger)) \(ok ? "ok" : "failed: \(why)")")
            if ok {
                self.probeFailures = 0
                self.nextTriggerProbe = .distantPast
            } else {
                self.nextTriggerProbe = self.now().addingTimeInterval(LoadController.backoff[min(self.probeFailures, 2)])
                self.probeFailures += 1
            }
            self.setLiveAvailable(ok)
        }
    }

    private func setLiveAvailable(_ v: Bool) {
        guard v != liveAvailable else { return }
        liveAvailable = v
        if phase == .bundled { bridge.send(event: "app.liveAvailable", data: ["available": v]) }
        bridge.rebuildScripts()
    }

    /// Amendment 3's schedule: one check 1, 5, and 15 minutes apart after a failed live load, only while the bundled
    /// page is on the title or main menu. A check that falls due elsewhere (mid-race) waits until the page is back on
    /// the title or main menu, and keeps its place in the schedule.
    private func scheduleRecheck() {
        recheck?.cancel()
        recheckWaiting = false
        guard rechecksDone < LoadController.backoff.count else { return }
        let delay = LoadController.backoff[rechecksDone]
        let a = attempt
        let w = DispatchWorkItem { [weak self] in
            guard let self, a == self.attempt, self.phase == .bundled else { return }
            guard self.bundledMayCheck else {
                self.recheckWaiting = true
                BKLog.say("load: live check \(self.rechecksDone + 1) waits for the title or main menu (screen \(self.lastScreen ?? "none"))")
                return
            }
            self.runRecheck()
        }
        recheck = w
        BKLog.say("load: live check \(rechecksDone + 1) in \(Int(delay)) s")
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: w)
    }

    private func runRecheck() {
        recheckWaiting = false
        rechecksDone += 1
        let a = attempt
        probeLive(config.liveOrigin) { [weak self] ok, why in
            guard let self, a == self.attempt, self.phase == .bundled else { return }
            BKLog.say("load: live check \(self.rechecksDone) after a failed live load: \(ok ? "ok" : "failed: \(why)")")
            self.setLiveAvailable(ok)
            if !ok { self.scheduleRecheck() }
        }
    }

    private func screenChanged(_ screen: String) {
        lastScreen = screen
        onScreen?(screen)
        guard bundledMayCheck else { return }
        if recheckWaiting { runRecheck() } else if let t = triggerWaiting { triggerWaiting = nil; probeForLive(trigger: t) }
    }

    private func cancelRechecks() {
        recheck?.cancel()
        recheck = nil
        rechecksDone = 0
        recheckWaiting = false
        triggerWaiting = nil
    }

    // MARK: timers and the probe

    private func arm(_ seconds: TimeInterval, _ fn: @escaping () -> Void) {
        cancelTimer()
        let w = DispatchWorkItem(block: fn)
        timer = w
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: w)
    }

    private func cancelTimer() {
        timer?.cancel()
        timer = nil
    }

    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        c.urlCache = nil
        c.timeoutIntervalForRequest = probeTimeout
        c.timeoutIntervalForResource = probeTimeout
        c.waitsForConnectivity = false
        return URLSession(configuration: c, delegate: NoRedirects(), delegateQueue: nil)
    }()

    /// 5.2 step 3: OK only for HTTP 200 from version.txt itself. A redirect is not followed, so it fails the probe, as
    /// it does on Android.
    private final class NoRedirects: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    /// `GET <origin>/version.txt`, no-store, 3 s; OK only for HTTP 200 and a commit SHA as the body (a captive portal
    /// or an error page fails). Calls back once, on the main thread.
    static func probe(_ origin: String, done: @escaping (Bool, String) -> Void) {
        guard let url = URL(string: origin + "/version.txt") else { return done(false, "bad origin") }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: probeTimeout)
        req.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        var finished = false
        let finish: (Bool, String) -> Void = { ok, why in
            DispatchQueue.main.async {
                guard !finished else { return }
                finished = true
                done(ok, why)
            }
        }
        let task = session.dataTask(with: req) { data, response, error in
            if let error { return finish(false, (error as NSError).localizedDescription) }
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            let body = String(data: data ?? Data(), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let sha = body.range(of: #"^[0-9a-f]{7,40}\z"#, options: .regularExpression) != nil
            finish(status == 200 && sha, status == 200 ? (sha ? "ok" : "body is not a version") : "HTTP \(status)")
        }
        task.resume()
        DispatchQueue.main.asyncAfter(deadline: .now() + probeTimeout + 0.2) {
            task.cancel()
            finish(false, "timeout")
        }
    }
}
