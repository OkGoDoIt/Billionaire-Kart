package com.okgodoit.billionairekart

/**
 * What the WebView shows (docs/native/offline-updates.md). The game always loads from the device, at one address, from the
 * version [GameVersions] picks. A downloaded version must prove itself: `app.boot` within 10 s, `app.ready` within 60, and
 * no `app.bootFailed` or crash before that, or the one before it loads ([GameVersions.failed] says what becomes of it).
 * While the app is off the screen nothing is held against a version: the clock stands still, and a renderer the system
 * takes back is started again on return. The copy the app shipped with has no clock on it, because there is nothing left to
 * fall back to, unless it runs as a version kept for store builds: then the usual one is.
 *
 * A renderer that crashes is started again at most three times a minute, then the shipped copy loads once, the version that
 * kept crashing is put aside, and then nothing reloads until the app comes back to the foreground, is launched again, or the
 * player presses Reload (amendment 4). Coming back, or the page asking for a version, starts that count over. This also decides when to look
 * for a newer version: never during a race.
 *
 * A page without a picture is nobody's fault here, and no other page or version would have one: the app starts again in a new
 * process ([noPicture]).
 *
 * Plain Kotlin with every side effect behind [Effects], so the JVM tests drive it with a fake clock.
 */
class Shell(private val versions: GameVersions, private val startPath: String, private val fx: Effects) {
    interface Effects {
        fun now(): Long
        /** Load a URL in the main frame (the document-start snapshot is refreshed first). [changed]: from another version
            than the page before it, so nothing the WebView kept of that page may be used again. */
        fun load(url: String, changed: Boolean)
        /** Run [fn] after [ms] on the main thread; the returned function cancels it. */
        fun after(ms: Long, fn: () -> Unit): () -> Unit
        /** Repeated crashes: nothing loads by itself any more, show the screen with Reload (true); starting again (false). */
        fun stopped(on: Boolean)
        /** Start the app again in a new process ([RestartActivity]). False: it did so moments ago ([Restarts]), and only the
            player may have it done now ([asked]). */
        fun restart(asked: Boolean): Boolean
        /** The player is in the app at this moment. Android says that the app has left the screen only a second or two after they left it. */
        val front: Boolean
        fun log(message: String)
        /** For the list that reaches the server ([ProblemLog]). */
        fun problem(kind: String, message: String, reason: String? = null) {}
    }

    enum class Phase { IDLE, LOADING, BOOTING, READY, STOPPED }

    var phase = Phase.IDLE
        private set
    /** Last `app.state.screen` the page reported; null until a new page says. */
    var lastScreen: String? = null
        set(value) {
            field = value
            if (value == "race") { if (versions.stop()) checkAt = 0 } else if (value != null) check()
        }

    /** Nothing a restart would interrupt, including a race whose pause menu is showing. */
    val onMenu get() = phase == Phase.READY && (lastScreen == "title" || lastScreen == "main")

    private var watch: (() -> Unit)? = null
    private var nextCheck: (() -> Unit)? = null
    /** No check for a newer version before this time. */
    private var checkAt = 0L
    private var online = true
    private val crashes = ArrayDeque<Long>()
    private var shippedTried = false
    /** The app is off the screen, and the renderer died there. */
    private var away = false
    private var goneWhileAway = false
    /** The page has no picture ([noPicture]). */
    var blind = false
        private set
    /** And the player sees the screen that says so. */
    private var told = false

    private val starting get() = phase == Phase.LOADING || phase == Phase.BOOTING

    fun start(reason: String = "launch", shippedOnly: Boolean = false, wanted: GameVersion? = null) {
        val v = if (shippedOnly || startPath.isNotEmpty()) versions.shipped else wanted ?: versions.pick()
        val changed = phase != Phase.IDLE && v.sha != versions.running.sha
        if (phase != Phase.IDLE) fx.problem("reloaded", reason)
        versions.loading(v)
        phase = Phase.LOADING
        goneWhileAway = false
        blind = false
        lastScreen = null
        fx.log("$reason: ${if (v.downloaded) "downloaded" else "shipped"} version ${v.sha.take(7)}")
        if (away) versions.left()
        expect()
        fx.load(Origins.BUNDLED + startPath.ifEmpty { "/" }, changed)
    }

    /** Another version can take the place of the one that is running: always for a downloaded one, and for the copy the app
     *  came with only while it runs as a version kept for store builds. */
    private val hasOther get() = versions.running.downloaded || versions.visiting === versions.running

    /** Only a version that another can stand in for is on the clock, and only while the player can see it. */
    private fun expect() {
        watch?.invoke()
        val (ms, why) = if (phase == Phase.LOADING) BOOT_MS to "no app.boot in 10 s" else READY_MS to "no app.ready in 60 s"
        watch = if (starting && !away && hasOther) fx.after(ms) { bootFailed(why) } else null
    }

    private fun bootFailed(why: String, broken: Boolean = false): Boolean {
        watch?.invoke()
        watch = null
        if (starting) fx.problem("start_failed", why)
        if (!starting || !hasOther) return false
        versions.failed(versions.running, why, broken)
        start("the version before it")
        return true
    }

    /**
     * The picture is lost for good, or there was none to begin with, and no other page in this process would get one. That
     * says nothing about the version. The app starts again, or asks the player when it did so moments ago. Without
     * the player it waits for [onFront], because nothing may come to the front by itself.
     */
    private fun noPicture() {
        watch?.invoke()
        watch = null
        if (starting && !away) versions.left()
        phase = Phase.STOPPED
        blind = true
        if (!fx.front || fx.restart(asked = false) || told) return
        told = true
        fx.log("no picture, and the app has just started again for that: not until Try again")
        fx.problem("stopped", "", "webgl")
        fx.stopped(true)
    }

    /** A core message from the page. */
    fun onMessage(cmd: String, detail: String = "") {
        when (cmd) {
            "app.boot" -> if (phase == Phase.LOADING) {
                phase = Phase.BOOTING
                expect()
            }
            "app.bootFailed" -> if (detail.startsWith("webgl")) { if (!blind) noPicture() }
                else bootFailed("app.bootFailed $detail", broken = detail.startsWith("module")) // the page's word for a script that failed
            "app.graphicsLost" -> if (!blind) noPicture()
            "app.ready" -> if (starting) {
                watch?.invoke()
                watch = null
                phase = Phase.READY
                versions.booted(versions.running)
                fx.log("ready")
                checkLater(SETTLE_MS)
            }
        }
    }

    fun onMainFrameError(what: String) { bootFailed("main frame failed: $what") }

    /** The app left the screen. If it is closed from there, that says nothing about the version that was loading. */
    fun onBackground() {
        if (away) return
        away = true
        if (starting) versions.left()
        expect()
    }

    /**
     * The renderer died (the caller has already put a fresh, empty WebView in place). [crashed] false: the system took it
     * back, for memory. Off the screen the page waits for [onForeground]. Returns false when the shell has stopped: then
     * nothing loads until [onForeground], Reload, or a relaunch.
     */
    fun onRendererGone(crashed: Boolean = true): Boolean {
        if (blind) {
            if (told) fx.stopped(true) // over the fresh WebView
            return false
        }
        if (away) {
            goneWhileAway = true
            return true
        }
        if (crashed && bootFailed("renderer gone")) return true
        val t = fx.now()
        while (crashes.isNotEmpty() && t - crashes.first() >= CRASH_WINDOW_MS) crashes.removeAt(0)
        crashes.addLast(t)
        if (!shippedTried) {
            shippedTried = crashes.size > CRASH_MAX
            if (shippedTried) versions.keptCrashing(versions.running)
            start(if (shippedTried) "the page keeps crashing" else "renderer gone (${crashes.size} in a minute)", shippedOnly = shippedTried)
            return true
        }
        watch?.invoke()
        phase = Phase.STOPPED
        fx.problem("stopped", "the page kept ending")
        fx.log("the page keeps crashing: not reloading until Reload or the app comes back to the foreground")
        fx.stopped(true)
        return false
    }

    /** The app came back to the foreground after [awayMs] in the background. After a crash stop: start. Counts cleared. */
    fun onForeground(awayMs: Long) {
        val wasAway = away
        away = false
        if (blind || restartAfterStop("foreground")) return
        forgetCrashes()
        if (goneWhileAway) return start("the page ended while the app was away")
        if (wasAway && starting) {
            versions.loading(versions.running)
            expect()
        }
        if (awayMs >= LONG_AWAY_MS && onMenu && versions.pick().sha != versions.running.sha) return start("back after a while")
        check()
    }

    /** The player is in the app again, also after a dialog over it. */
    fun onFront() { if (blind) noPicture() }

    /** Reload pressed on the stopped screen, the same as coming back to the foreground. False when it was not stopped. */
    fun restartAfterStop(why: String): Boolean {
        if (phase != Phase.STOPPED) return false
        if (blind) return fx.restart(asked = true)
        forgetCrashes()
        fx.stopped(false)
        start("$why after repeated crashes")
        return true
    }

    private fun forgetCrashes() {
        crashes.clear()
        shippedTried = false
    }

    fun onNetwork(up: Boolean) {
        if (up && !online) checkAt = 0
        online = up
        if (up) check()
    }

    /** Look for a newer version, quietly, if it is time and nobody is racing. */
    private fun check() {
        if (!versions.enabled || startPath.isNotEmpty() || phase != Phase.READY || lastScreen == "race" || !online || versions.updating || fx.now() < checkAt) return
        checkAt = fx.now() + CHECK_MS
        versions.update(online = false, progress = { _, _ -> }) { result ->
            if (result == "failed" && checkAt != 0L) checkAt = fx.now() + RETRY_MS
            checkLater(maxOf(1000L, checkAt - fx.now()))
        }
    }

    private fun checkLater(ms: Long) {
        nextCheck?.invoke()
        nextCheck = fx.after(ms) { nextCheck = null; check() }
    }

    /** `update.use`: load the version that is ready, or leave a kept one for the usual one. False when there is no other. */
    fun use(beforeLoad: () -> Unit): Boolean {
        val v = versions.wanted()
        if (v.sha == versions.running.sha) return false
        beforeLoad()
        forgetCrashes()
        start("asked for", wanted = v)
        return true
    }

    companion object {
        const val BOOT_MS = 10_000L
        const val READY_MS = 60_000L
        const val CHECK_MS = 600_000L
        const val RETRY_MS = 60_000L
        const val SETTLE_MS = 3_000L
        /** Away this long, and back on a menu: a newer version loads, as at a launch. */
        const val LONG_AWAY_MS = 600_000L
        const val CRASH_MAX = 3
        const val CRASH_WINDOW_MS = 60_000L
    }
}
