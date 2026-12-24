package com.okgodoit.billionairekart

import org.json.JSONArray
import org.json.JSONObject

/*
 * Play on TV (architecture 3.6.14 and 9.5): which second screen is a TV, and when the running game moves to it and back.
 * Plain Kotlin with every side effect behind [TvSwitch.Effects], so the JVM tests drive it with a fake clock. The Android
 * half is TvDisplay.kt.
 */

/** One of a screen's modes. */
data class Mode(val id: Int, val w: Int, val h: Int, val hz: Float)

/** What Android says about one screen besides the one the game's own window is on. */
data class SecondScreen(
    val id: Int,
    val name: String,
    val kind: Kind,
    val w: Int,
    val h: Int,
    val hz: Float,
    /** Android offers it for an app's own picture (FLAG_PRESENTATION). */
    val offered: Boolean = true,
    val private: Boolean = false,
    val on: Boolean = true,
) {
    /** How a screen is connected. A flag, a name, or a size cannot tell a TV from the back of a folding phone; this can. */
    enum class Kind { UNKNOWN, BUILT_IN, CABLE,
        /** Miracast: Smart View, and most makers' own screen casting. */
        WIRELESS,
        /** Developer options. */
        SIMULATED,
        /** An app made it: a live stream, a recording, a shared screen. */
        APP,
        /** The same, by Google Play services: Google Cast. */
        CAST;
        companion object {
            /** From `Display.getType()`, which has had the same numbers since Android 8, or the words of `Display.toString()`
                where the system does not let an app ask, and the package that made the screen. */
            fun of(type: Int?, text: String): Kind {
                val kind = when (type) {
                    1 -> BUILT_IN
                    2 -> CABLE
                    3 -> WIRELESS
                    4 -> SIMULATED
                    5 -> APP
                    else -> when (Regex(", type ([A-Z_]+)").find(text)?.groupValues?.get(1)) {
                        "BUILT_IN", "INTERNAL" -> BUILT_IN
                        "HDMI", "EXTERNAL" -> CABLE
                        "WIFI" -> WIRELESS
                        "OVERLAY" -> SIMULATED
                        "VIRTUAL" -> APP
                        else -> UNKNOWN
                    }
                }
                return if (kind == APP && Regex(", owner com\\.google\\.android\\.gms\\b").containsMatchIn(text)) CAST else kind
            }
        }
    }

    enum class Verdict {
        /** The game moves there by itself. */
        TV,
        /** It may be a TV: the player can choose it, and nothing happens until they do. */
        ASK,
        NO,
    }

    /**
     * [debug]: a simulated screen (developer options) counts as a TV, to test with.
     * Never the back or the inside of a folding phone, a handheld's second panel, or a screen that an app made, which is
     * how a live stream or a recording looks. Two emulators that took any second screen for a TV went black for players
     * who had none (docs/research/play-on-tv.md).
     *
     * Google Cast is offered, not taken: its screen can stay in the list after the cast has ended, and its picture is about
     * half a second late, so the game is better off on the phone, with the TV as its mirror, until the player says otherwise.
     * A screen that stands upright is asked about too: on Android 8 to 10 a phone's second panel passes for a cable.
     */
    fun verdict(debug: Boolean): Verdict = when {
        id == 0 || !offered || private || !on || w <= 0 || h <= 0 -> Verdict.NO
        kind == Kind.CABLE || kind == Kind.WIRELESS || kind == Kind.SIMULATED && debug -> if (w > h) Verdict.TV else Verdict.ASK
        kind == Kind.CAST || kind == Kind.UNKNOWN -> Verdict.ASK
        else -> Verdict.NO
    }

    /** `link` of `display.changed`; null when Android will not say. */
    val link: String? get() = when (kind) {
        Kind.CABLE -> "cable"
        Kind.WIRELESS -> "miracast"
        Kind.CAST -> "cast"
        Kind.BUILT_IN, Kind.SIMULATED, Kind.APP -> "other"
        Kind.UNKNOWN -> null
    }

    /** `external` of `display.changed`. */
    fun toJson(): JSONObject = JSONObject().put("w", maxOf(w, h)).put("h", minOf(w, h)).put("hz", Math.round(hz))

    companion object {
        /**
         * The size of the game's picture in CSS pixels in a window of [w] by [h] pixels: 540 on the short side, as on an
         * Android TV. A WebView keeps the density of the phone wherever it is, so without this a sharp phone would leave the
         * game about 480 by 270 on a TV, and a dull one far too much room.
         */
        fun css(w: Int, h: Int): Pair<Float, Float> {
            val short = 540f
            return if (w >= h) short * w / h to short else short to short * h / w
        }

        /**
         * A TV that came up at 30 pictures a second or fewer (4K over an older cable or adapter) has a faster mode as a rule: the one to
         * ask for among [modes] (id, width, height, rate), or 0 to leave it. Phones may ignore the wish.
         */
        fun fasterMode(modes: List<Mode>, now: Mode): Int {
            if (now.hz >= 49f) return 0
            return modes.filter { it.hz in 49f..61f && it.w <= now.w && it.w >= 1280 && it.w * now.h == it.h * now.w }
                .maxWithOrNull(compareBy<Mode> { it.w }.thenBy { it.hz })?.id ?: 0
        }

        /** The best of [screens]: the one used before, else a cable before the air, else the largest, and of two casts the later one. */
        fun best(screens: List<SecondScreen>, debug: Boolean, used: String?): SecondScreen? = screens
            .filter { it.verdict(debug) != Verdict.NO }
            .sortedWith(compareByDescending<SecondScreen> { it.verdict(debug) == Verdict.TV }.thenByDescending { it.name == used }
                .thenByDescending { it.kind == Kind.CABLE }.thenByDescending { it.kind != Kind.CAST }
                .thenByDescending { if (it.kind == Kind.CAST) it.id.toLong() else it.w.toLong() * it.h }.thenBy { it.id })
            .firstOrNull()
    }
}

/**
 * Moves the one running game. The order matters: the controller page is ready first, then the TV's window is up, and only
 * then does the game move. Until that moment the player has the whole game on the phone, so nothing that fails on the way
 * can leave them without it. A refusal is tried again for a while, because Android refuses a window for a moment while a
 * screen settles or a prompt is closing.
 */
class TvSwitch(private val fx: Effects, private val memory: Memory, private val debug: Boolean) {
    interface Effects {
        /** Run [fn] after [ms] on the main thread; the returned function cancels it. */
        fun after(ms: Long, fn: () -> Unit): () -> Unit
        /** Load the controller page out of sight. It answers with [controllerReady] or [controllerFailed]. */
        fun prepare()
        /** Put an empty window on [screen]. False: refused. It answers with [windowUp] once it can be seen. */
        fun open(screen: SecondScreen): Boolean
        /** The game goes into the TV's window, and the controller shows on the phone. False: it could not. */
        fun move(screen: SecondScreen): Boolean
        /** The game comes back to the phone, wherever it is now, and the controller and the TV's window go. */
        fun home()
        /** The TV changed its size while the game is on it. */
        fun resized(screen: SecondScreen)
        fun report(data: JSONObject)
        /** A race in progress waits for Resume, with its sound. */
        fun pauseRace()
        fun now(): Long
        /** The phone is locked, or about to be: that turns a TV off, too, and can end a connection through the air. */
        fun locked(): Boolean
        /** For this device only: it names the TV. */
        fun log(message: String)
    }

    /** What outlives the app. */
    interface Memory {
        /** The TV the game was last on, by name. */
        var used: String?
        /** Screens the player sent the game back from at once, twice: they never get it by themselves again. */
        var asks: Set<String>
        /** The one it was sent back from once. A screen that is no TV is there at every start, so this has to last, too. */
        var quick: String?
    }

    private enum class State { HERE, CONTROLLER, WINDOW, THERE }

    private var state = State.HERE
    /** The screen the game could be on, or is on. */
    var screen: SecondScreen? = null
        private set
    /** The game is on the TV. */
    val away get() = state == State.THERE
    private val moving get() = state == State.CONTROLLER || state == State.WINDOW

    /** The page's screen, once it can take input; null while a page loads. */
    private var page: String? = null
    private var front = false
    /** Play here, or a move that failed: not again by itself until the TV goes away or the player asks. */
    private var stay = false
    /** A TV that is only off, as while the phone is locked: Play here still holds for it when it is on again. */
    private var asleep: Int? = null
    private var asked = false
    private var movedAt = 0L
    private var movedByItself = false
    private var tries = 0
    private var gaveUp = 0
    /** How often in a row the game was on the TV only for moments. */
    private var losses = 0
    private var lostAt = Long.MIN_VALUE / 2
    private var pageEnds = 0
    private var controlled = false
    private var soon: (() -> Unit)? = null
    private var deadline: (() -> Unit)? = null
    private var again: (() -> Unit)? = null
    private var sent: String? = null

    // What the page hears of an attempt, for the numbers and the problem reports. Nothing here decides anything.
    /** Who began the last attempt, and when. */
    private var by = "auto"
    private var startedAt = 0L
    /** The steps since the last one that went wrong, as the codes of `display.changed`: never a screen's name. */
    private val trail = ArrayDeque<Pair<Long, String>>()
    /** What the trail said last of the TV: it is there. */
    private var there = false

    /** Every screen there is now. [own]: the screen the game's own window is on; anything but the phone's own (0) means
        that the app runs on the TV already (a desktop mode), and then it is a game in a window like any other. */
    fun screens(all: List<SecondScreen>, own: Int) {
        val next = if (own != 0) null else {
            // the one in use stays the one in use, whatever else is plugged in
            val current = if (!away && !moving) null else screen?.let { s -> all.firstOrNull { it.id == s.id && it.verdict(debug) != SecondScreen.Verdict.NO } }
            current ?: SecondScreen.best(all, debug, memory.used)
        }
        val before = screen
        if (all.none { it.id == asleep }) asleep = null
        if (next == before) { if (next != null) found(); return }
        screen = next
        var why: String? = null
        var failed = false
        if (before != null && next?.id != before.id) {
            fx.log("tv: ${before.name} is gone")
            // with the app itself on the TV now, nothing went away
            if (own == 0) { gone(); why = cause(tvGone = true, listed = all.any { it.id == before.id }) }
            asleep = if (stay && all.any { it.id == before.id }) before.id else null
            stay = false
            gaveUp = 0
            pageEnds = 0
            if (away) { lost(); comeHome(pause = true) } else {
                // a page that asked waits on while there is another TV to go to
                failed = moving && why == "lost" && !(asked && next != null)
                why = if (failed) "gone" else null
                if (moving) stop()
            }
        } else if (next != null && before != null) {
            if (next.w != before.w || next.h != before.h) step("resized")
            if (away) fx.resized(next)
        }
        if (next != null && next.id != before?.id) {
            // a loose cable stays one while it goes on and off; after a quiet minute it is a new try
            if (fx.now() - lostAt > CALM_MS) losses = 0
            stay = losses >= LOSSES || next.id == asleep
            asleep = null
            found()
            fx.log("tv: ${next.name} (${next.kind}, ${next.w}x${next.h} at ${next.hz} Hz), ${next.verdict(debug)}")
        }
        report(failed, why = why)
        automatic()
    }

    /** `app.state`: the page can take input. Null: another page is on its way. */
    fun page(name: String?) {
        val first = page == null
        if (name == null && !first) step("page_ended")
        page = name
        if (name == null) {
            sent = null
            controlled = false
            if (moving) stop() else if (away) { deadline?.invoke(); deadline = null }
        } else if (away) { if (first) awaitControls() }
        else automatic()
    }

    /** The game is in front, and nothing covers it. Coming to the front gives a move that failed another chance. */
    fun front(on: Boolean) {
        if (on == front) return
        front = on
        step(if (on) "front" else "behind")
        if (on) automatic()
        else if (moving && !asked) stop()
    }

    /** The app left the screen: the TV shows the phone again, and gets the game back when the player returns. */
    fun background() {
        val was = away
        if (front) step("behind")
        front = false
        if (was) comeHome(pause = false) else if (moving) stop()
        report(why = if (was) "background" else null)
    }

    /** `display.use`. [here]: not from the page, but the player's Play here on the phone. */
    fun use(external: Boolean, here: Boolean = false) {
        if (external) {
            step("asked")
            if (away || moving) { asked = true; return }
            stay = false
            gaveUp = 0
            losses = 0
            if (screen == null || page == null) { attempt("player"); return report(failed = true, why = "not_ready") }
            memory.asks -= screen!!.name
            begin(byHand = true)
        } else {
            val was = away
            if (screen != null) stay = true
            if (was) rejected()
            if (was) comeHome(pause = true) else if (moving) stop()
            report(why = if (!was) null else if (here) "play_here" else "game")
        }
    }

    /** Sent back within seconds of moving by itself: the second time in a row, this screen has to be chosen from then on. */
    private fun rejected() {
        val name = screen?.name ?: return
        if (!movedByItself || fx.now() - movedAt > QUICK_MS) { memory.quick = null; return }
        if (memory.quick == name) { memory.asks += name; memory.quick = null; fx.log("tv: $name only when asked from now on") } else memory.quick = name
    }

    private fun canMove(): Boolean {
        val s = screen ?: return false
        return state == State.HERE && front && !stay && page != null && page != "pad" && s.verdict(debug) == SecondScreen.Verdict.TV &&
            s.name !in memory.asks && gaveUp < GIVE_UPS
    }

    private fun automatic(atLeast: Long = SETTLE_MS) {
        if (!canMove() || soon != null) return
        // A screen that has just been connected can go and come back while it settles. One that keeps doing so gets more
        // time after each round, and then the game stays where the player can use it.
        val wait = when { losses < 3 -> SETTLE_MS; losses == 3 -> 3_000L; else -> 10_000L }
        soon = fx.after(maxOf(atLeast, wait)) { soon = null; if (canMove()) begin(byHand = false) }
    }

    /** The TV is gone, or its window. */
    private fun lost() {
        lostAt = fx.now()
        if (fx.now() - movedAt >= STEADY_MS) losses = 0
        else if (++losses >= LOSSES) { stay = true; fx.log("tv: it does not stay connected: only when asked from here on") }
    }

    private fun begin(byHand: Boolean) {
        soon?.invoke(); soon = null
        asked = byHand
        movedByItself = !byHand
        tries = 0
        state = State.CONTROLLER
        attempt(if (byHand) "player" else "auto")
        if (!byHand) step("auto")
        fx.log("tv: getting ready (${if (byHand) "asked for" else "by itself"})")
        deadline = fx.after(if (byHand) ASKED_MS else READY_MS) {
            step("timeout")
            fail("not ready in time", if (state == State.CONTROLLER) "controller" else if (again != null) "no_window" else "no_scene")
        }
        fx.prepare()
    }

    fun controllerReady() {
        if (state != State.CONTROLLER) return
        state = State.WINDOW
        step("ready")
        step("opening")
        open()
    }

    private fun open() {
        again = null
        val s = screen ?: return fail("no screen", "gone")
        if (fx.open(s)) return
        step("refused")
        if (++tries >= TRIES) return fail("Android refused the window $tries times", "no_window")
        again = fx.after(TRY_MS) { if (state == State.WINDOW) open() }
    }

    fun windowUp() {
        if (state != State.WINDOW) return
        val s = screen ?: return fail("no screen", "gone")
        step("open")
        if (!fx.move(s)) return fail("the game could not move", "no_move")
        step("moved")
        deadline?.invoke()
        state = State.THERE
        movedAt = fx.now()
        memory.used = s.name
        controlled = false
        fx.log("tv: the game is on ${s.name}")
        report(arrived = true)
        awaitControls()
    }

    /** A page from before the controller would leave the player with buttons that do nothing. One that is still building a race
        says nothing either, which takes a slow phone many seconds. */
    private fun awaitControls() {
        deadline?.invoke()
        deadline = if (controlled) null else fx.after(CONTROLS_MS) {
            deadline = null
            if (away && !controlled) { step("timeout"); controllerFailed("no controls from the page") }
        }
    }

    /** The page said what the controller shows. */
    fun controls() { controlled = true }

    fun controllerFailed(why: String) {
        if (state == State.HERE) return
        step("controller")
        if (!away) return fail(why, "controller")
        fx.log("tv: controller: $why")
        stay = true
        comeHome(pause = true)
        report(failed = true, why = "controller")
    }

    /** The system took the TV's window away, or the window died, and the screen may still be there. [tvGone]: it is not, or
        it went and has come back since. */
    fun windowGone(why: String, tvGone: Boolean = false) {
        if (away) {
            fx.log("tv: the window is gone ($why)")
            val cause = cause(tvGone, listed = !tvGone)
            if (tvGone) gone() else if (cause == "closed") step("refused")
            lost()
            comeHome(pause = true)
            report(why = cause)
            automatic(RETURN_MS)
        } else if (state == State.WINDOW) {
            // while it was still coming up: one more of the tries
            if (tvGone) gone() else step("refused")
            if (++tries >= TRIES) fail("the window closed ($why)", if (tvGone) "gone" else "no_window")
            else { again?.invoke(); again = fx.after(TRY_MS) { if (state == State.WINDOW) open() } }
        }
    }

    /** The page's process ended, and the controller's with it. A second time with the same TV, the game stays here. */
    fun pageEnded() {
        step("page_ended")
        page = null
        sent = null
        if (state == State.HERE) return
        if (++pageEnds >= PAGE_ENDS) stay = true
        val was = away
        if (was) comeHome(pause = false) else stop()
        report(why = if (was) "page_ended" else null)
    }

    /** The page hears of a move nobody asked for, too: that one is for the numbers, and it shows nothing for it. */
    private fun fail(message: String, why: String) {
        fx.log("tv: staying on the phone: $message")
        gaveUp++
        if (asked) stay = true
        stop()
        report(failed = true, why = why)
    }

    /** Still on the phone: forget the move. */
    private fun stop() {
        clear()
        state = State.HERE
        fx.home()
    }

    private fun comeHome(pause: Boolean) {
        clear()
        state = State.HERE
        fx.home()
        step("home")
        fx.log("tv: the game is back on the phone")
        if (pause && page == "race") fx.pauseRace()
    }

    private fun clear() {
        for (t in listOf(soon, deadline, again)) t?.invoke()
        soon = null; deadline = null; again = null
        asked = false
    }

    // ---- what the page hears of it ----

    private fun attempt(who: String) {
        by = who
        startedAt = fx.now()
    }

    /** The same thing again is one step. */
    private fun step(code: String) {
        if (trail.lastOrNull()?.second == code) return
        trail.addLast(fx.now() to code)
        if (trail.size > STEPS) trail.removeFirst()
    }

    /** The TV's window and the list of screens both see a TV go and come, in either order: one step. */
    private fun found() { if (!there) step("found"); there = true }
    private fun gone() { if (there) step("gone"); there = false }

    /** How long ago each was, the oldest first. Told once. */
    private fun steps() = JSONArray(trail.map { (at, code) -> JSONArray(listOf(fx.now() - at, code)) }).also { trail.clear() }

    /** Why the game is home when the TV or its window went by itself. A TV that is off because the phone is locked was not
        lost, nor was one whose window closed before Android said that the player has left. `closed`: the TV is there, the player
        is, too, and the system does not say why it closed the window. [listed]: Android still has the screen. */
    private fun cause(tvGone: Boolean, listed: Boolean): String =
        if (fx.locked() || listed && !front) "background" else if (tvGone) "lost" else "closed"

    fun data(): JSONObject = JSONObject().put("external", screen?.toJson() ?: JSONObject.NULL).put("using", if (away) "external" else "device").put("link", screen?.link)

    /** `display.changed`, when it says something new. A page that has just said hello gets it whatever was said before.
        [why]: the attempt failed, or the game is back. [arrived]: it has just come to the TV. */
    fun report(failed: Boolean = false, hello: Boolean = false, why: String? = null, arrived: Boolean = false) {
        val data = data()
        val text = data.toString()
        if (!failed && !hello && text == sent) return
        sent = text
        // all of this belongs to one message: never again with a later one, or to the next page
        if (failed) data.put("failed", true)
        if (why != null) data.put("why", why)
        if (failed || arrived) data.put("by", by).put("ms", fx.now() - startedAt)
        if (failed || why == "lost" || why == "closed") data.put("steps", steps())
        fx.report(data)
    }

    companion object {
        const val SETTLE_MS = 250L
        const val TRY_MS = 250L
        const val TRIES = 12
        /** The page gives up on a move it asked for after six seconds. */
        const val ASKED_MS = 5_500L
        const val READY_MS = 12_000L
        const val CONTROLS_MS = 20_000L
        const val RETURN_MS = 1_500L
        const val QUICK_MS = 15_000L
        const val STEADY_MS = 15_000L
        const val CALM_MS = 60_000L
        const val LOSSES = 6
        const val GIVE_UPS = 3
        const val PAGE_ENDS = 2
        const val STEPS = 20
    }
}

/** `display.controls`, checked before the controller gets it: known fields, small numbers, and only the game's own picture names. */
object TvControls {
    private val MODES = setOf("menu", "race", "idle")
    private val HANDLING = setOf("classic", "instant", "grip", "fixed", "smooth", "linear")
    private val PICTURE = Regex("[a-z0-9_-]{0,32}")

    fun of(args: JSONObject): JSONObject? {
        val out = JSONObject()
        out.put("mode", (args.opt("mode") as? String)?.takeIf { it in MODES } ?: return null)
        out.put("handling", ((args.opt("handling") ?: "classic") as? String)?.takeIf { it in HANDLING } ?: return null)
        val rolls = args.optJSONArray("rolls") ?: org.json.JSONArray()
        if (rolls.length() > 32) return null
        for (i in 0 until rolls.length()) if ((rolls.opt(i) as? String)?.matches(PICTURE) != true) return null
        out.put("rolls", rolls)
        (args.opt("language") as? String)?.takeIf { it.length <= 16 }?.let { out.put("language", it) }
        for (key in listOf("item", "racer", "say", "desc")) if (args.has(key)) {
            val v = args.opt(key) as? String ?: return null
            if (v.length > 256 || (key == "item" || key == "racer") && !v.matches(PICTURE)) return null
            out.put(key, v)
        }
        for (key in listOf("intro", "gasLeft", "gold", "roll")) if (args.has(key)) out.put(key, args.opt(key) as? Boolean ?: return null)
        for (key in listOf("p", "rank", "count", "tier", "uses")) if (args.has(key)) {
            val n = (args.opt(key) as? Number)?.toDouble() ?: return null
            if (n !in 0.0..99.0 || n != Math.rint(n)) return null
            out.put(key, n.toInt())
        }
        return out
    }

    private val ACTIONS = setOf("up", "down", "left", "right", "confirm", "back", "pause")

    /** What the controller page sends back: a menu press, or both thumbs together. Null: neither. */
    fun input(message: JSONObject): JSONObject? {
        if (message.has("action")) return (message.opt("action") as? String)?.takeIf { it in ACTIONS }?.let { JSONObject().put("action", it) }
        val steer = (message.opt("steer") as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return null
        val out = JSONObject().put("steer", steer.coerceIn(-1.0, 1.0))
        for (key in listOf("pastStop", "gas", "brake", "fire", "lifted", "home")) out.put(key, message.optBoolean(key, false))
        return out
    }

    /** Both thumbs up. */
    fun released(): JSONObject = JSONObject().put("steer", 0).put("gas", false).put("brake", false).put("lifted", true)
}
