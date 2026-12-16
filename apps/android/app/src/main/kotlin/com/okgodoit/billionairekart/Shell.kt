package com.okgodoit.billionairekart

/**
 * What the WebView shows (docs/native/offline-updates.md). The game always loads from the device, at one address, from the
 * version [Versions] picks. A downloaded version must prove itself: `app.boot` within 10 s, `app.ready` within 60, and no
 * `app.bootFailed` or crash before that, or it is dropped and the one before it loads. The copy the app shipped with has
 * no clock on it: there is nothing left to fall back to.
 *
 * A renderer that crashes is started again at most three times a minute, then the shipped copy loads once, and then
 * nothing reloads until the app comes back to the foreground, is launched again, or the player presses Reload
 * (amendment 4). This also decides when to look for a newer version: never during a race.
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
        fun log(message: String)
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

    private var watch: (() -> Unit)? = null
    private var nextCheck: (() -> Unit)? = null
    /** No check for a newer version before this time. */
    private var checkAt = 0L
    private var online = true
    private val crashes = ArrayDeque<Long>()
    private var crashLoop = false

    fun start(reason: String = "launch") {
        val v = if (crashLoop || startPath.isNotEmpty()) versions.shipped else versions.pick()
        val changed = phase != Phase.IDLE && v.sha != versions.running.sha
        versions.loading(v)
        phase = Phase.LOADING
        lastScreen = null
        fx.log("$reason: ${if (v.downloaded) "downloaded" else "shipped"} version ${v.sha.take(7)}")
        expect(BOOT_MS, "no app.boot in 10 s")
        fx.load(Origins.BUNDLED + startPath.ifEmpty { "/" }, changed)
    }

    /** Only a downloaded version is on the clock. */
    private fun expect(ms: Long, why: String) {
        watch?.invoke()
        watch = if (versions.running.downloaded) fx.after(ms) { bootFailed(why) } else null
    }

    private fun bootFailed(why: String): Boolean {
        watch?.invoke()
        watch = null
        if ((phase != Phase.LOADING && phase != Phase.BOOTING) || !versions.running.downloaded) return false
        versions.failed(versions.running, why)
        start("the version before it")
        return true
    }

    /** A core message from the page. */
    fun onMessage(cmd: String, detail: String = "") {
        when (cmd) {
            "app.boot" -> if (phase == Phase.LOADING) {
                phase = Phase.BOOTING
                expect(READY_MS, "no app.ready in 60 s")
            }
            "app.bootFailed" -> bootFailed("app.bootFailed $detail")
            "app.ready" -> if (phase == Phase.LOADING || phase == Phase.BOOTING) {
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

    /** The app left the screen: a clock that runs out meanwhile would blame the version. */
    fun onBackground() {
        watch?.invoke()
        watch = null
    }

    /**
     * The renderer died (the caller has already put a fresh, empty WebView in place). Returns true when a page loads
     * again, false when the shell has stopped: then nothing loads until [onForeground], Reload, or a relaunch.
     */
    fun onRendererGone(): Boolean {
        if (bootFailed("renderer gone")) return true
        val t = fx.now()
        while (crashes.isNotEmpty() && t - crashes.first() >= CRASH_WINDOW_MS) crashes.removeAt(0)
        crashes.addLast(t)
        if (!crashLoop) {
            crashLoop = crashes.size > CRASH_MAX
            start(if (crashLoop) "the page keeps crashing" else "renderer gone (${crashes.size} in a minute)")
            return true
        }
        watch?.invoke()
        phase = Phase.STOPPED
        fx.log("the page keeps crashing: not reloading until Reload or the app comes back to the foreground")
        fx.stopped(true)
        return false
    }

    /** The app came back to the foreground after [awayMs] in the background. After a crash stop: start, counts cleared. */
    fun onForeground(awayMs: Long) {
        if (restartAfterStop("foreground")) return
        val onMenu = phase == Phase.READY && (lastScreen == "title" || lastScreen == "main")
        if (awayMs >= LONG_AWAY_MS && onMenu && versions.pick().sha != versions.running.sha) return start("back after a while")
        check()
    }

    /** Reload pressed on the stopped screen, the same as coming back to the foreground. False when it was not stopped. */
    fun restartAfterStop(why: String): Boolean {
        if (phase != Phase.STOPPED) return false
        crashes.clear()
        crashLoop = false
        fx.stopped(false)
        start("$why after repeated crashes")
        return true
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

    /** `update.use`: load the version that is ready. False when there is none. */
    fun use(beforeLoad: () -> Unit): Boolean {
        if (versions.pick().sha == versions.running.sha) return false
        beforeLoad()
        start("asked for")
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
