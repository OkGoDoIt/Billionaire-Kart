package com.okgodoit.billionairekart

/**
 * The load controller (architecture 5.2): decides between the live origin and the bundled copy, watches the live load,
 * and never loops. Plain Kotlin with every side effect behind [Effects], so the JVM tests drive it with a fake clock.
 *
 * START → (debug start path: load it, no watchdog) → forced bundled / no network → BUNDLED
 *       → probe <live>/version.txt (3 s) → fail → BUNDLED
 *       → load <live>/ → error, or no commit in 8 s, or no app.boot within 5 s of commit, or app.bootFailed → BUNDLED
 *       → app.ready → LIVE
 * BUNDLED is final for the attempt. From BUNDLED the shell only re-probes (foreground after 60 s away, network back)
 * and tells the page `app.liveAvailable`; it switches to live only when the page asks (`nav.goLive`).
 * A live load that fails after the probe passed (a bad deploy that still answers version.txt) clears liveAvailable and
 * checks the live origin again 1, 5, and 15 min later (amendment 3), only while the bundled page is on the title or main
 * menu: a check that falls due elsewhere waits for the page to get back there. The other triggers are held off for the
 * same steps, so the bundled page does not offer Online straight back into the failure. app.ready resets the schedule.
 * The network coming back after being gone earns one check with no wait, at most every 10 s; off the menu it waits for it.
 * A renderer crash restarts at START, at most three times a minute; then the bundled copy once; then nothing reloads
 * until the app comes back to the foreground, is launched again, or the player presses Reload on the screen that says so
 * (amendment 4).
 */
class Shell(
    private val liveOrigin: String,
    private val forceBundled: Boolean,
    private val startPath: String,
    private val checkNetwork: Boolean,
    private val fx: Effects,
) {
    interface Effects {
        fun now(): Long
        fun networkUp(): Boolean
        /** GET <live>/version.txt with no cache, 3 s; answers true only for a 200 whose body is a commit SHA. */
        fun probe(done: (Boolean) -> Unit)
        /** Load a URL in the main frame (a load the shell starts: the document-start snapshot is refreshed first). */
        fun load(url: String)
        fun stopLoading()
        /** Run [fn] after [ms] on the main thread; the returned function cancels it. */
        fun after(ms: Long, fn: () -> Unit): () -> Unit
        fun liveAvailableChanged(available: Boolean)
        /** Repeated crashes: nothing loads by itself any more, show the screen with Reload (true); starting again (false). */
        fun stopped(on: Boolean)
        fun log(message: String)
    }

    enum class Phase { IDLE, PROBING, LIVE_LOADING, LIVE_COMMITTED, LIVE_BOOTING, LIVE, BUNDLED, UNWATCHED, STOPPED }

    var phase = Phase.IDLE
        private set
    var liveAvailable = false
        private set
    var liveFailedAt = 0L
        private set
    /** Last `app.state.screen` the page reported. A live check that waited for the menu runs when it gets there. */
    var lastScreen: String? = null
        set(value) {
            field = value
            if (recheckWaiting && mayCheck()) runRecheck() else networkCheck()
        }

    private var attempt = 0
    private var timer: (() -> Unit)? = null
    private var reprobeFails = 0
    private var reprobeNotBefore = 0L
    private var reprobing = false
    private var linkProbing = false
    /** Live loads that failed since the last one that reached app.ready (the probe answered, the page did not). */
    private var liveFails = 0
    /** Times of recent renderer crashes, and whether they have already sent START to the bundled copy once. */
    private val crashes = ArrayDeque<Long>()
    private var crashBundled = false
    /** Amendment 3: timed live checks after a failed live load (at most three), and one due while off the menu. */
    private var rechecksDone = 0
    private var recheckTimer: (() -> Unit)? = null
    private var recheckWaiting = false
    /** The network came back after being gone and no live check has started since: one runs with no wait. */
    private var networkCame = false
    private var networkCheckedAt: Long? = null
    private var networkTimer: (() -> Unit)? = null

    /** Cold launch, or the restart after a renderer crash. */
    fun start() {
        val gen = next()
        liveAvailable = false
        forgetNetworkCheck() // START checks for itself
        if (startPath.isNotEmpty()) {
            phase = Phase.UNWATCHED
            val origin = if (forceBundled) Origins.BUNDLED else liveOrigin
            fx.log("start path $startPath on $origin, no watchdog")
            fx.load(origin + startPath)
            return
        }
        if (forceBundled) return bundled("forced", afterLive = false)
        if (checkNetwork && !fx.networkUp()) return bundled("no network", afterLive = false)
        phase = Phase.PROBING
        fx.probe { ok ->
            if (gen != attempt) return@probe
            if (ok) loadLive("/") else bundled("probe failed", afterLive = false)
        }
    }

    /**
     * The renderer died (the caller has already put a fresh, empty WebView in place). Returns true when a page loads
     * again, false when the shell has stopped: then nothing loads until [onForeground] or a relaunch.
     */
    fun onRendererGone(): Boolean {
        val t = fx.now()
        while (crashes.isNotEmpty() && t - crashes.first() >= CRASH_WINDOW_MS) crashes.removeAt(0)
        crashes.addLast(t)
        // Once the bundled copy has had its try, any later crash stops, however long the bundled copy held
        // (amendment 4, as iOS CrashLimit): only the foreground or a relaunch starts again.
        if (!crashBundled && crashes.size <= CRASH_MAX) {
            fx.log("renderer gone (${crashes.size} in a minute): start again")
            start()
            return true
        }
        if (!crashBundled) {
            crashBundled = true
            liveAvailable = false
            bundled("renderer keeps crashing; the bundled copy, once", afterLive = false)
            return true
        }
        next()
        phase = Phase.STOPPED
        fx.log("renderer keeps crashing: not reloading until Reload or the app comes back to the foreground")
        fx.stopped(true)
        return false
    }

    /** The guard on `nav.goLive` (3.6.2, amendment 11): only from the bundled page, on its title or main menu. */
    fun mayGoLive(origin: String?): Boolean = origin == Origins.BUNDLED && phase == Phase.BUNDLED && onMenu()

    /**
     * `nav.goLive {then, url?}` from a bundled page on the title or main menu. With a link (amendment 11, already
     * checked by the caller), [beforeLoad] makes it the live page's launchUrl and the live copy loads `/`, as for a link
     * at a cold start (5.6). If the live origin does not answer, the page hears `app.liveAvailable {available:false}`.
     * The check may take 3 s. When the player has left the menu meanwhile (started a race), nothing loads: the page only
     * hears that the live game is there.
     */
    fun goLive(then: String, beforeLoad: (() -> Unit)? = null) {
        if (phase != Phase.BUNDLED) return
        val gen = attempt
        fx.probe { ok ->
            if (gen != attempt || phase != Phase.BUNDLED) return@probe
            if (!ok) return@probe setLiveAvailable(false)
            reprobeFails = 0
            reprobeNotBefore = 0
            if (!onMenu()) {
                fx.log("live is up, but the page left the menu (screen $lastScreen): staying")
                return@probe setLiveAvailable(true)
            }
            next()
            beforeLoad?.invoke()
            loadLive(if (beforeLoad == null && then == "online") "/?go=online" else "/")
        }
    }

    /**
     * A room or Online link reached the bundled copy on its title or main menu (amendment 2): check the live origin,
     * and if it answers (and [stillOk] still holds), call [beforeLoad] (the caller makes the link the next page's
     * launchUrl) and load live `/`. A link is the player's own act, so it is checked even while the re-probe backoff
     * after a failed live load is running. Returns false when no check was started (not bundled, or a check already
     * running): the caller gives the link to the current page. Otherwise [done] runs later with whether the live copy
     * is loading. A check that finds the site up tells the bundled page so, even when the player has left the menu.
     */
    fun liveForLink(beforeLoad: () -> Unit, stillOk: () -> Boolean, done: (Boolean) -> Unit): Boolean {
        if (phase != Phase.BUNDLED || linkProbing) return false
        linkProbing = true
        val gen = attempt
        fx.probe { ok ->
            linkProbing = false
            if (gen != attempt || phase != Phase.BUNDLED) return@probe done(false)
            if (!ok) {
                setLiveAvailable(false)
                return@probe done(false)
            }
            reprobeFails = 0
            reprobeNotBefore = 0
            setLiveAvailable(true)
            if (!stillOk()) return@probe done(false)
            next()
            beforeLoad()
            loadLive("/")
            done(true)
        }
        return true
    }

    /** The main frame committed a navigation to [origin] (WebViewClient.onPageStarted). */
    fun onCommit(origin: String?) {
        if (phase != Phase.LIVE_LOADING || origin != liveOrigin) return
        cancelTimer()
        phase = Phase.LIVE_COMMITTED
        val gen = attempt
        timer = fx.after(BOOT_MS) { if (gen == attempt && phase == Phase.LIVE_COMMITTED) bundled("no app.boot within 5 s") }
    }

    /** Main-frame load error, or an HTTP 5xx for the main frame. */
    fun onMainFrameError(origin: String?, what: String) {
        if (origin != liveOrigin) return
        when (phase) {
            Phase.LIVE_LOADING, Phase.LIVE_COMMITTED, Phase.LIVE_BOOTING -> bundled("main frame failed: $what")
            else -> {}
        }
    }

    /** A core message from a main-frame page on [origin]. */
    fun onMessage(cmd: String, origin: String) {
        if (origin != liveOrigin) return
        when (cmd) {
            "app.boot", "app.hello" -> if (phase == Phase.LIVE_LOADING || phase == Phase.LIVE_COMMITTED) {
                cancelTimer()
                phase = Phase.LIVE_BOOTING
            }
            "app.bootFailed" -> if (phase in WATCHED) bundled("app.bootFailed")
            "app.ready" -> if (phase in WATCHED) {
                cancelTimer()
                phase = Phase.LIVE
                liveFails = 0
                cancelRechecks()
                fx.log("live")
            }
        }
    }

    /** The app came back to the foreground after [awayMs] in the background. After a crash stop: START, counts cleared. */
    fun onForeground(awayMs: Long) {
        if (restartAfterStop("foreground")) return
        if (awayMs >= AWAY_MS) reprobe("foreground")
    }

    /**
     * Reload pressed on the stopped screen, the same as coming back to the foreground. Returns false when the shell was
     * not stopped.
     */
    fun restartAfterStop(why: String): Boolean {
        if (phase != Phase.STOPPED) return false
        crashes.clear()
        crashBundled = false
        fx.log("$why after repeated crashes: start again")
        fx.stopped(false)
        start()
        return true
    }

    /** The OS network changed: gone, or back after being gone (the caller sends changes only). */
    fun onNetwork(up: Boolean) {
        forgetNetworkCheck()
        if (!up || phase == Phase.LIVE || phase == Phase.STOPPED) return
        networkCame = true
        networkCheck()
    }

    /** The one check the network's return earned: no 1, 5, or 15 min wait, but never off the menu or twice in 10 s. */
    private fun networkCheck() {
        if (!networkCame || networkTimer != null || phase != Phase.BUNDLED || reprobing || !mayCheck()) return
        val wait = networkCheckedAt?.let { it + NETWORK_GAP_MS - fx.now() } ?: 0
        if (wait > 0) {
            networkTimer = fx.after(wait) { networkTimer = null; networkCheck() }
            return
        }
        networkCheckedAt = fx.now()
        reprobe("network back", noWait = true)
    }

    private fun forgetNetworkCheck() {
        networkCame = false
        networkTimer?.invoke()
        networkTimer = null
    }

    private fun onMenu() = lastScreen == "title" || lastScreen == "main"

    /**
     * Where a link from outside and the checks for the live game may run: the menu, and "Can't reach the online server".
     * The page shows that screen only for a link it could not follow, never over a race, its results, or a room, and a
     * player who opens the link again there is trying again.
     */
    fun mayCheck() = onMenu() || lastScreen == "linkUnreachable"

    private fun reprobe(why: String, noWait: Boolean = false) {
        if (phase != Phase.BUNDLED || reprobing) return
        if (!mayCheck()) return
        if (!noWait) {
            if (fx.now() < reprobeNotBefore) return
            if (liveFails > 0 && fx.now() < liveFailedAt + BACKOFF_MS[minOf(liveFails - 1, BACKOFF_MS.size - 1)]) return
        }
        forgetNetworkCheck()
        reprobing = true
        val gen = attempt
        fx.probe { ok ->
            reprobing = false
            if (gen != attempt || phase != Phase.BUNDLED) return@probe
            if (ok) {
                reprobeFails = 0
                reprobeNotBefore = 0
            } else {
                reprobeNotBefore = fx.now() + BACKOFF_MS[minOf(reprobeFails, BACKOFF_MS.size - 1)]
                reprobeFails++
            }
            fx.log("re-probe ($why): ${if (ok) "live reachable" else "still unreachable"}")
            setLiveAvailable(ok)
            networkCheck() // the network went and came back while this one ran
        }
    }

    /** The next of the 1, 5, 15 min checks after a failed live load (amendment 3); none after the third. */
    private fun scheduleRecheck() {
        recheckTimer?.invoke()
        recheckTimer = null
        recheckWaiting = false
        if (rechecksDone >= BACKOFF_MS.size) return
        val delay = BACKOFF_MS[rechecksDone]
        val gen = attempt
        fx.log("live check ${rechecksDone + 1} in ${delay / 1000} s")
        recheckTimer = fx.after(delay) {
            recheckTimer = null
            if (gen != attempt || phase != Phase.BUNDLED) return@after
            if (mayCheck()) runRecheck()
            else {
                recheckWaiting = true
                fx.log("live check ${rechecksDone + 1} waits for the title or main menu (screen $lastScreen)")
            }
        }
    }

    private fun runRecheck() {
        recheckWaiting = false
        forgetNetworkCheck()
        rechecksDone++
        val gen = attempt
        fx.probe { ok ->
            if (gen != attempt || phase != Phase.BUNDLED) return@probe
            fx.log("live check $rechecksDone after a failed live load: ${if (ok) "live reachable" else "still unreachable"}")
            setLiveAvailable(ok)
            if (!ok) scheduleRecheck()
        }
    }

    private fun cancelRechecks() {
        recheckTimer?.invoke()
        recheckTimer = null
        recheckWaiting = false
        rechecksDone = 0
    }

    private fun setLiveAvailable(available: Boolean) {
        if (liveAvailable == available) return
        liveAvailable = available
        fx.liveAvailableChanged(available)
    }

    private fun loadLive(path: String) {
        phase = Phase.LIVE_LOADING
        forgetNetworkCheck() // the live game has just answered
        val gen = attempt
        fx.log("loading live $liveOrigin$path")
        fx.load(liveOrigin + path)
        timer = fx.after(COMMIT_MS) {
            if (gen == attempt && phase == Phase.LIVE_LOADING) {
                fx.stopLoading()
                bundled("not committed within 8 s")
            }
        }
    }

    /**
     * [afterLive]: a live load was started and failed (watchdog, app.bootFailed, main-frame error). Live is then not
     * offered again until a re-probe after the backoff; the bundled page's snapshot (installed by [Effects.load]) says so.
     */
    private fun bundled(why: String, afterLive: Boolean = true) {
        next()
        phase = Phase.BUNDLED
        liveFailedAt = fx.now()
        if (afterLive) {
            liveFails++
            liveAvailable = false // no page to tell: the page being replaced is the failed live one
            scheduleRecheck()
        }
        fx.log("bundled: $why")
        fx.load(Origins.BUNDLED + "/")
    }

    private fun next(): Int {
        cancelTimer()
        return ++attempt
    }

    private fun cancelTimer() {
        timer?.invoke()
        timer = null
    }

    companion object {
        const val COMMIT_MS = 8_000L
        const val BOOT_MS = 5_000L
        const val AWAY_MS = 60_000L
        val BACKOFF_MS = longArrayOf(60_000L, 300_000L, 900_000L)
        const val NETWORK_GAP_MS = 10_000L
        const val CRASH_MAX = 3
        const val CRASH_WINDOW_MS = 60_000L
        private val WATCHED = setOf(Phase.LIVE_LOADING, Phase.LIVE_COMMITTED, Phase.LIVE_BOOTING)
    }
}
