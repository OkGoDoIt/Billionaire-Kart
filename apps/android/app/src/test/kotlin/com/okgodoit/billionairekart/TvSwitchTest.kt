package com.okgodoit.billionairekart

import com.okgodoit.billionairekart.SecondScreen.Kind
import com.okgodoit.billionairekart.SecondScreen.Verdict
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Play on TV: which screen is a TV, and that the one running game is always somewhere the player can reach it. */
class TvSwitchTest {
    private val cable = SecondScreen(2, "Samsung", Kind.CABLE, 1920, 1080, 60f)
    private val air = SecondScreen(3, "Living Room", Kind.WIRELESS, 1920, 1080, 60f)

    /** A phone and its TV, with a clock that only [pass] moves. */
    private class Phone(debug: Boolean = false) : TvSwitch.Effects, TvSwitch.Memory {
        private class Timer(val at: Long, val fn: () -> Unit)
        private val timers = mutableListOf<Timer>()
        var clock = 0L
        val did = mutableListOf<String>()
        val reports = mutableListOf<JSONObject>()
        /** How many windows Android refuses before it allows one. */
        var refuses = 0
        var moves = true
        /** Where the game is, as the Android half would have it. */
        var onTv = false
        override var used: String? = null
        override var asks = emptySet<String>()
        override var quick: String? = null
        var locked = false
        private val names = mutableSetOf<String>()
        val switch = TvSwitch(this, this, debug)

        override fun after(ms: Long, fn: () -> Unit): () -> Unit {
            val t = Timer(clock + ms, fn).also { timers += it }
            return { timers -= t }
        }
        override fun prepare() { did += "prepare" }
        override fun open(screen: SecondScreen): Boolean { did += "open ${screen.id}"; return refuses-- <= 0 }
        override fun move(screen: SecondScreen): Boolean { if (moves) onTv = true; did += "move"; return moves }
        override fun home() { onTv = false; did += "home" }
        override fun resized(screen: SecondScreen) { did += "resized" }
        override fun report(data: JSONObject) { check(data); reports += data }
        override fun pauseRace() { did += "pause" }
        override fun now() = clock
        override fun locked() = locked
        override fun log(message: String) {}

        fun pass(ms: Long) {
            val end = clock + ms
            while (true) {
                val t = timers.filter { it.at <= end }.minByOrNull { it.at } ?: break
                timers -= t
                clock = t.at
                t.fn()
            }
            clock = end
        }
        fun screens(vararg s: SecondScreen, own: Int = 0) { names += s.map { it.name }; switch.screens(s.toList(), own) }
        fun ready(page: String = "main") { switch.page(page); switch.front(true) }
        /** The controller and the window answer as they should. */
        fun arrive() { pass(TvSwitch.SETTLE_MS); switch.controllerReady(); switch.windowUp(); switch.controls() }
        val using get() = reports.last().getString("using")
        val failed get() = reports.last().optBoolean("failed")
        val external get() = reports.lastOrNull()?.optJSONObject("external")
        val why get() = reports.last().opt("why")
        val by get() = reports.last().opt("by")
        val ms get() = (reports.last().opt("ms") as? Number)?.toLong()
        /** The trail of the last message, and how long ago each step was. */
        val steps get() = trail(reports.last())?.map { it.second }
        val ago get() = trail(reports.last())?.map { it.first }
        val failures get() = reports.filter { it.optBoolean("failed") }

        /** Every message of every test: only what the page and the server know, each part only where it belongs, and never what the TV is called. */
        private fun check(data: JSONObject) {
            for (name in names) assertFalse("$name in $data", name in data.toString())
            assertTrue("$data", setOf("external", "using", "link", "failed", "why", "by", "ms", "steps").containsAll(data.keys().asSequence().toSet()))
            val failed = data.has("failed"); val away = data.getString("using") == "external"
            if (data.has("link")) { assertFalse("$data", data.isNull("external")); assertTrue("$data", data.getString("link") in LINKS) }
            if (data.has("why")) { assertFalse("$data", away); assertTrue("$data", data.getString("why") in if (failed) FAILED else BACK) }
            if (failed) assertTrue("$data", data.has("why") && data.has("by") && !away)
            assertEquals("$data", data.has("by"), data.has("ms"))
            if (data.has("by")) { assertTrue("$data", failed || away); assertTrue("$data", data.getString("by") in setOf("auto", "player") && data.getLong("ms") >= 0) }
            assertEquals("$data", failed || data.opt("why") in setOf("lost", "closed"), data.has("steps"))
            val steps = trail(data) ?: return
            assertTrue("$data", steps.size in 1..20 && steps.all { it.second in STEPS })
            val ago = steps.map { it.first }
            assertTrue("the oldest first: $data", ago.last() >= 0 && ago == ago.sortedDescending())
        }
    }

    private companion object {
        fun trail(data: JSONObject): List<Pair<Long, String>>? = data.optJSONArray("steps")?.let { all ->
            (0 until all.length()).map { i -> all.getJSONArray(i).let { assertEquals(2, it.length()); it.getLong(0) to it.getString(1) } }
        }
        val LINKS = setOf("cable", "miracast", "cast", "other") // and airplay, which is Apple's
        val FAILED = setOf("no_scene", "no_window", "no_move", "controller", "gone", "not_ready")
        val BACK = setOf("play_here", "game", "lost", "closed", "controller", "background", "page_ended")
        val STEPS = setOf("found", "gone", "resized", "asked", "auto", "ready", "opening", "open", "moved", "home", "front", "behind", "timeout", "refused", "controller", "page_ended")
    }

    // ---- which screen is a TV ----

    @Test fun onlyACableOrTheAirIsATv() {
        assertEquals(Verdict.TV, cable.verdict(false)); assertEquals(Verdict.TV, air.verdict(false))
        for (kind in listOf(Kind.BUILT_IN, Kind.APP, Kind.SIMULATED)) assertEquals("$kind", Verdict.NO, cable.copy(kind = kind).verdict(false))
        assertEquals("a simulated screen, to test with", Verdict.TV, cable.copy(kind = Kind.SIMULATED).verdict(true))
        assertEquals("Google Cast is offered", Verdict.ASK, cable.copy(kind = Kind.CAST).verdict(false))
        assertEquals("a system that will not say", Verdict.ASK, cable.copy(kind = Kind.UNKNOWN).verdict(false))
        assertEquals("a phone's second panel on Android 10 passes for a cable", Verdict.ASK, cable.copy(w = 1080, h = 2340).verdict(false))
        for (s in listOf(cable.copy(id = 0), cable.copy(offered = false), cable.copy(private = true), cable.copy(on = false), cable.copy(w = 0, h = 0)))
            assertEquals("$s", Verdict.NO, s.verdict(true))
    }

    @Test fun whatAndroidCallsAScreen() {
        assertEquals(listOf(Kind.UNKNOWN, Kind.BUILT_IN, Kind.CABLE, Kind.WIRELESS, Kind.SIMULATED, Kind.APP), (0..5).map { Kind.of(it, "") })
        // Android 8 has other words for the same, and the number wins over the words
        for ((word, kind) in mapOf("BUILT_IN" to Kind.BUILT_IN, "INTERNAL" to Kind.BUILT_IN, "HDMI" to Kind.CABLE, "EXTERNAL" to Kind.CABLE, "WIFI" to Kind.WIRELESS, "OVERLAY" to Kind.SIMULATED, "NEW" to Kind.UNKNOWN))
            assertEquals(word, kind, Kind.of(null, "Display id 2: DisplayInfo{\"TV\", real 1920 x 1080, type $word, state ON}"))
        val cast = "Display id 7: DisplayInfo{\"Chromecast\", density 213, type VIRTUAL, state ON, owner com.google.android.gms (uid 10009), FLAG_SECURE, FLAG_PRESENTATION}"
        assertEquals(Kind.CAST, Kind.of(5, cast)); assertEquals(Kind.CAST, Kind.of(null, cast))
        for (owner in listOf("com.discord", "com.zhiliaoapp.musically", "com.google.android.gmsx", "com.samsung.android.smartmirroring"))
            assertEquals(owner, Kind.APP, Kind.of(5, cast.replace("com.google.android.gms", owner)))
    }

    @Test fun theBestOfSeveralScreens() {
        fun best(vararg s: SecondScreen, used: String? = null) = SecondScreen.best(s.toList(), false, used)?.id
        val back = SecondScreen(1, "Built-in Screen", Kind.BUILT_IN, 912, 596, 60f)
        assertNull(best(back)); assertNull(best())
        assertEquals("a cable before the air", 2, best(back, air, cable))
        assertEquals("but the one from last time first", 3, best(air, cable, used = "Living Room"))
        assertEquals("a TV before one to ask about", 3, best(cable.copy(id = 9, kind = Kind.CAST), air))
        assertEquals("a cast that ended can stay in the list: the later one", 8, best(air.copy(id = 5, kind = Kind.CAST), air.copy(id = 8, kind = Kind.CAST)))
    }

    @Test fun theSizeOfThePageAndTheRateOfTheTv() {
        assertEquals(960f to 540f, SecondScreen.css(1920, 1080)); assertEquals(960f to 540f, SecondScreen.css(3840, 2160))
        assertEquals("an ultrawide", 1260f, SecondScreen.css(2520, 1080).first, 0.1f); assertEquals("4:3", 720f to 540f, SecondScreen.css(1024, 768))
        assertEquals("on its side", 540f to 960f, SecondScreen.css(1080, 1920))
        val slow = Mode(1, 3840, 2160, 30f)
        val modes = listOf(slow, Mode(2, 1920, 1080, 60f), Mode(3, 2560, 1440, 59.9f), Mode(4, 1920, 1200, 60f), Mode(5, 1920, 1080, 120f), Mode(6, 640, 360, 60f))
        assertEquals("the sharpest at 60 of the same shape", 3, SecondScreen.fasterMode(modes, slow))
        assertEquals("fast enough: left alone", 0, SecondScreen.fasterMode(modes, modes[1])); assertEquals(0, SecondScreen.fasterMode(listOf(slow), slow))
        assertEquals(60f, RaceMode.forTv(listOf(60f, 90f, 120f), 60f)); assertEquals("an even multiple", 120f, RaceMode.forTv(listOf(90f, 120f), 60f))
        assertEquals("none fits evenly", 90f, RaceMode.forTv(listOf(90f), 60f)); assertEquals("a TV at 30", 60f, RaceMode.forTv(listOf(60f, 90f), 30f)); assertEquals(60f, RaceMode.forTv(listOf(60f), 120f))
        assertEquals("50 in Europe", 60f, RaceMode.forTv(listOf(60f, 120f), 50f)); assertEquals(0f, RaceMode.forTv(emptyList(), 60f))
    }

    // ---- there and back ----

    @Test fun connectedTheGameMovesByItselfInTheRightOrder() {
        val p = Phone()
        p.ready("race"); p.screens(cable)
        assertEquals("device", p.using); assertEquals(1920, p.external!!.getInt("w"))
        p.arrive()
        assertEquals(listOf("prepare", "open 2", "move"), p.did)
        assertTrue(p.onTv); assertEquals("external", p.using); assertEquals("Samsung", p.used)
    }

    @Test fun connectedBeforeLaunchItWaitsForThePageAndThePlayer() {
        val p = Phone()
        p.screens(cable); p.pass(5000); assertTrue(p.did.isEmpty())
        p.switch.front(true); p.pass(5000); assertTrue("no page yet", p.did.isEmpty())
        p.switch.page("pad"); p.pass(5000); assertTrue("this phone is a controller for another screen", p.did.isEmpty())
        p.switch.page("title"); p.arrive(); assertTrue(p.onTv)
    }

    @Test fun aScreenThatFlickersWhileItConnectsMovesNothing() {
        val p = Phone(); p.ready()
        p.screens(cable); p.pass(100); p.screens(); p.pass(5000)
        assertFalse("prepare" in p.did); assertNull(p.external)
        p.screens(cable.copy(id = 4)); p.arrive(); assertTrue(p.onTv)
    }

    @Test fun theTvGoesAwayMidRace() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.arrive(); p.did.clear()
        p.switch.windowGone("the screen is gone") // Android's window hears first
        assertEquals(listOf("home", "pause"), p.did); assertFalse(p.onTv)
        p.screens(); p.pass(20000)
        assertEquals("once", listOf("home", "pause"), p.did); assertNull(p.external); assertEquals("device", p.using)
        p.screens(cable.copy(id = 5)); p.arrive(); assertTrue("plugged in again", p.onTv)
    }

    @Test fun onAMenuThereIsNothingToPause() {
        val p = Phone(); p.ready("main"); p.screens(cable); p.arrive(); p.did.clear()
        p.screens(); assertEquals(listOf("home"), p.did)
    }

    @Test fun aBriefDropComesBackToTheSameTv() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.arrive()
        p.switch.windowGone("cancelled"); assertFalse(p.onTv); assertNotNull("still plugged in", p.external)
        p.pass(TvSwitch.RETURN_MS); p.arrive(); assertTrue(p.onTv)
        p.pass(TvSwitch.STEADY_MS)
        repeat(20) { p.switch.windowGone("cancelled"); p.pass(TvSwitch.RETURN_MS); p.arrive(); assertTrue("round $it", p.onTv); p.pass(TvSwitch.STEADY_MS) }
    }

    @Test fun aTvThatNeverStaysConnectedDoesNotTossTheRaceAround() {
        for (sameScreen in listOf(true, false)) { // the window alone, or the whole TV under a new id
            val p = Phone(); p.ready("race"); p.screens(cable); p.arrive()
            repeat(30) { i ->
                if (p.onTv) { p.pass(1000); if (sameScreen) p.switch.windowGone("cancelled") else { p.screens(); p.screens(cable.copy(id = 20 + i)) } }
                p.pass(11_000); p.switch.controllerReady(); p.switch.windowUp(); p.switch.controls()
            }
            assertFalse("it ends on the phone", p.onTv); assertEquals("after a few rounds", TvSwitch.LOSSES, p.did.count { it == "pause" })
            if (!sameScreen) {
                p.screens(); p.screens(cable.copy(id = 90)); p.pass(20_000); assertFalse("on and off once more changes nothing", p.onTv || p.did.last().startsWith("prep"))
                p.screens(); p.pass(TvSwitch.CALM_MS); p.screens(cable.copy(id = 91)); p.arrive(); assertTrue("the next evening it is a TV again", p.onTv); continue
            }
            p.switch.use(true); p.arrive(); assertTrue("and can be asked for", p.onTv)
        }
    }

    @Test fun playHereLastsUntilTheTvIsConnectedAgainOrAskedFor() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.arrive(); p.pass(60000); p.did.clear()
        p.switch.use(false)
        assertEquals(listOf("home", "pause"), p.did); assertEquals("device", p.using); assertNotNull(p.external)
        p.switch.page("main"); p.switch.front(false); p.switch.front(true); p.screens(cable.copy(hz = 50f)); p.pass(60000)
        assertFalse("not by itself", p.onTv)
        p.switch.use(true); p.arrive(); assertTrue("asked for", p.onTv)
        p.pass(60000); p.switch.use(false); p.screens(); p.screens(cable.copy(id = 6)); p.arrive(); assertTrue("connected again", p.onTv)
    }

    @Test fun aScreenSentAwayAtOnceTwiceIsOnlyOfferedFromThenOn() {
        val p = Phone(); p.ready()
        for (id in 10..11) { p.screens(cable.copy(id = id)); p.arrive(); assertTrue(p.onTv); p.pass(2000); p.switch.use(false); p.screens() }
        p.screens(cable.copy(id = 12)); p.arrive(); assertFalse(p.onTv); assertEquals(setOf("Samsung"), p.asks); assertNotNull(p.external)
        p.switch.use(true); p.arrive(); assertTrue("the player wants it after all", p.onTv); assertTrue(p.asks.isEmpty())
    }

    @Test fun aScreenThatIsNoTvIsThereAtEveryStart() {
        var quick: String? = null; var asks = emptySet<String>()
        val starts = (1..4).map {
            val p = Phone().also { it.quick = quick; it.asks = asks }
            p.screens(cable); p.ready(); p.arrive(); val moved = p.onTv
            p.pass(3000); p.switch.use(false); quick = p.quick; asks = p.asks; moved
        }
        assertEquals(listOf(true, true, false, false), starts)
        val q = Phone(); q.ready(); q.screens(cable); q.arrive(); q.pass(3000); q.switch.use(false); q.switch.use(true); q.arrive(); q.pass(60000); q.switch.use(false)
        assertNull("a long race in between says that it is one", q.quick)
    }

    @Test fun googleCastIsMirroredUntilThePlayerChooses() {
        val p = Phone(); p.ready("race"); p.screens(air.copy(kind = Kind.CAST)); p.arrive()
        assertFalse(p.onTv); assertNotNull(p.external); assertTrue(p.did.isEmpty())
        p.switch.use(true); p.arrive(); assertTrue(p.onTv)
    }

    // ---- what can go wrong on the way ----

    @Test fun androidRefusesTheWindowForAMoment() {
        val p = Phone(); p.refuses = 5; p.ready("race"); p.screens(cable)
        p.pass(TvSwitch.SETTLE_MS); p.switch.controllerReady()
        assertFalse(p.onTv); p.pass(5 * TvSwitch.TRY_MS); p.switch.windowUp(); assertTrue(p.onTv)
    }

    @Test fun androidRefusesForGood() {
        val p = Phone(); p.refuses = 1000; p.ready("race"); p.screens(cable)
        repeat(20) { p.pass(TvSwitch.SETTLE_MS); p.switch.controllerReady(); p.pass(60000); p.switch.front(false); p.switch.front(true) }
        assertFalse(p.onTv); assertTrue("the page can tell a move nobody asked for", p.failures.isNotEmpty() && p.failures.all { it.getString("by") == "auto" })
        assertFalse("and never touches the race", "pause" in p.did)
        assertTrue("it gives up", p.did.count { it == "prepare" } <= TvSwitch.GIVE_UPS)
        p.switch.use(true); p.switch.controllerReady(); p.pass(TvSwitch.ASKED_MS)
        assertTrue("one that was asked for says so", p.failed); assertEquals("device", p.using)
        p.refuses = 0; p.switch.use(true); p.arrive(); assertTrue("and can be tried again", p.onTv)
    }

    @Test fun aControllerThatNeverComes() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.pass(60000)
        assertFalse("the TV was never touched", p.did.any { it.startsWith("open") }); assertFalse(p.onTv)
        val q = Phone(); q.ready(); q.screens(cable); q.pass(TvSwitch.SETTLE_MS); q.switch.controllerFailed("crash"); assertFalse(q.onTv); assertEquals("home", q.did.last())
    }

    @Test fun aWindowThatNeverShowsOrAGameThatCannotMove() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.pass(TvSwitch.SETTLE_MS); p.switch.controllerReady(); p.pass(60000)
        assertFalse(p.onTv); assertEquals("home", p.did.last())
        val q = Phone(); q.moves = false; q.ready("race"); q.screens(cable); q.arrive(); assertFalse(q.onTv); assertEquals("home", q.did.last()); assertFalse("pause" in q.did)
    }

    @Test fun aPageOrAControllerThatStopsAnsweringOnTheTv() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.pass(TvSwitch.SETTLE_MS); p.switch.controllerReady(); p.switch.windowUp()
        assertTrue(p.onTv); p.pass(TvSwitch.CONTROLS_MS)
        assertFalse("a page from before the controller", p.onTv); assertTrue(p.failed); p.pass(60000); assertFalse(p.onTv)
        val q = Phone(); q.ready("race"); q.screens(cable); q.arrive(); q.did.clear(); q.switch.controllerFailed("crash")
        assertEquals(listOf("home", "pause"), q.did); assertTrue(q.failed)
    }

    @Test fun thePageCrashesOnTheTv() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.arrive()
        p.switch.pageEnded(); assertFalse(p.onTv); assertFalse("no page to pause", "pause" in p.did)
        p.pass(60000); assertFalse(p.onTv)
        p.switch.page("title"); p.arrive(); assertTrue("the next page goes back", p.onTv)
        p.switch.pageEnded(); p.switch.page("title"); p.arrive(); assertFalse("a second crash: it stays on the phone", p.onTv)
    }

    @Test fun anOlderPageOnTheTvHasNoControls() {
        val p = Phone(); p.ready(); p.screens(cable); p.arrive(); p.pass(60000)
        p.switch.page(null); p.pass(60000); assertTrue("still loading", p.onTv)
        p.switch.page("title"); p.pass(TvSwitch.CONTROLS_MS); assertFalse("it never says what the controller shows", p.onTv); assertTrue(p.failed)
        val q = Phone(); q.ready(); q.screens(cable); q.arrive(); q.switch.page(null); q.switch.controls(); q.switch.page("title"); q.pass(60000)
        assertTrue("one that says so before anything else is fine", q.onTv)
    }

    @Test fun aNewPageStartsOnTheTvAndHearsWhereItIs() {
        val p = Phone(); p.ready(); p.screens(cable); p.arrive(); val n = p.reports.size
        p.switch.page(null); p.switch.report(hello = true)
        assertTrue(p.onTv); assertEquals(n + 1, p.reports.size); assertEquals("external", p.using); assertFalse(p.failed)
    }

    // ---- the phone around it ----

    @Test fun leavingTheAppGivesTheTvBack() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.arrive(); p.did.clear()
        p.switch.front(false); assertTrue("the shade is down: the picture stays", p.onTv)
        p.switch.background(); assertFalse(p.onTv); assertEquals("onStop has paused the race already", listOf("home"), p.did)
        p.pass(60000); assertFalse(p.onTv)
        p.switch.front(true); p.arrive(); assertTrue("back in the app, back on the TV", p.onTv)
    }

    @Test fun lockingThePhoneTurnsTheTvOffAndKeepsThePlayersChoice() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.arrive(); p.pass(60000); p.switch.use(false)
        fun lock() { p.switch.background(); p.screens(cable.copy(on = false)); p.pass(5000); p.screens(cable); p.switch.front(true); p.arrive() }
        lock(); assertFalse("Play here", p.onTv); lock(); assertFalse("and again", p.onTv)
        p.screens(cable.copy(on = false)); p.screens(); p.screens(cable); p.arrive(); assertTrue("unplugged in between, with the same id", p.onTv)
        p.pass(60000); lock(); assertTrue("on the TV before, on the TV after", p.onTv)
    }

    @Test fun leavingWhileItMoves() {
        for (step in 0..2) {
            val p = Phone(); p.ready("race"); p.screens(cable)
            if (step > 0) p.pass(TvSwitch.SETTLE_MS)
            if (step > 1) p.switch.controllerReady()
            p.switch.background(); p.switch.controllerReady(); p.switch.windowUp(); p.pass(60000)
            assertFalse("step $step", p.onTv)
            p.switch.front(true); p.arrive(); assertTrue("step $step", p.onTv)
        }
    }

    @Test fun theAppItselfIsOnTheTv() {
        val p = Phone(); p.ready(); p.screens(cable, own = 7); p.pass(60000)
        assertTrue("a desktop mode: a game in a window like any other", p.did.isEmpty()); assertNull(p.external)
        p.screens(cable); p.arrive(); assertTrue(p.onTv)
        p.screens(cable, own = 2); assertFalse("the window was dragged over there", p.onTv)
    }

    @Test fun aSecondTvDoesNotTakeTheGameFromTheFirst() {
        val p = Phone(); p.ready("race"); p.screens(air); p.arrive(); p.did.clear()
        p.screens(air, cable); p.pass(60000); assertTrue(p.did.isEmpty()); assertTrue(p.onTv)
        p.screens(air.copy(w = 1280, h = 720), cable); assertEquals("only its size", listOf("resized"), p.did)
    }

    @Test fun askingWithNothingConnected() {
        val p = Phone(); p.ready(); p.switch.use(true)
        assertTrue(p.failed); assertNull(p.external); p.switch.use(false); p.pass(60000); assertFalse(p.onTv)
    }

    @Test fun thePlayerCancelsAMove() {
        val p = Phone(); p.ready(); p.screens(cable.copy(kind = Kind.CAST)); p.switch.use(true); p.switch.controllerReady(); p.switch.use(false)
        p.switch.windowUp(); p.pass(60000); assertFalse(p.onTv); assertFalse(p.failed)
    }

    // ---- what the page hears, for the numbers and the problem reports ----

    @Test fun howATvIsConnected() {
        val links = Kind.entries.associateWith { cable.copy(kind = it).link }
        assertEquals("cable", links[Kind.CABLE]); assertEquals("miracast", links[Kind.WIRELESS]); assertEquals("cast", links[Kind.CAST]); assertEquals("other", links[Kind.SIMULATED])
        assertNull("not known: left out", links[Kind.UNKNOWN])
        for ((kind, link) in links) if (kind != Kind.BUILT_IN && kind != Kind.APP) {
            val p = Phone(debug = true); p.ready(); p.screens(cable.copy(kind = kind))
            assertEquals("$kind", link, p.reports.last().opt("link"))
            p.switch.use(true); p.arrive(); assertEquals("and on the TV", link, p.reports.last().opt("link"))
            p.screens(); assertFalse(p.reports.last().has("link"))
        }
    }

    @Test fun whoMovedTheGameAndHowLongItTook() {
        val p = Phone(); p.ready("race"); p.screens(cable); assertNull(p.by)
        p.pass(TvSwitch.SETTLE_MS); p.pass(900); p.switch.controllerReady(); p.pass(300); p.switch.windowUp()
        assertEquals("auto", p.by); assertEquals(1200L, p.ms); assertNull(p.why); assertFalse(p.failed)
        p.switch.report(hello = true); assertNull("the next page hears where the game is, and no more", p.by); assertNull(p.ms)
        p.switch.controls(); p.pass(60000); p.switch.use(false); p.pass(5000); p.switch.use(true); p.pass(700); p.switch.controllerReady(); p.switch.windowUp()
        assertEquals("player", p.by); assertEquals(700L, p.ms)
        val q = Phone(); q.ready(); q.screens(cable); q.pass(TvSwitch.SETTLE_MS + 400); q.switch.use(true); q.pass(100); q.switch.controllerReady(); q.switch.windowUp()
        assertEquals("asked for on the way: it had begun by itself", "auto", q.by); assertEquals(500L, q.ms)
    }

    @Test fun whyTheGameDidNotMove() {
        fun move(byHand: Boolean) = Phone().also { if (byHand) { it.ready(); it.screens(cable.copy(kind = Kind.CAST)); it.switch.use(true) } else { it.ready(); it.screens(cable); it.pass(TvSwitch.SETTLE_MS) } }
        for ((byHand, by) in listOf(false to "auto", true to "player")) {
            fun failed(what: String, why: String, ms: Long, last: String, go: (Phone) -> Unit) {
                val p = move(byHand); go(p)
                assertEquals("$what: once", 1, p.failures.size); val f = p.failures.single()
                assertEquals(what, why, f.getString("why")); assertEquals(what, by, f.getString("by")); assertEquals(what, ms, f.getLong("ms"))
                assertEquals(what, last, trail(f)!!.last().second)
                p.switch.report(hello = true); assertFalse("$what: not for the next page", p.failed || p.reports.last().has("why") || p.reports.last().has("steps"))
            }
            val limit = if (byHand) TvSwitch.ASKED_MS else TvSwitch.READY_MS
            failed("the controller page never came", "controller", limit, "timeout") { it.pass(60000) }
            failed("the controller broke", "controller", 200, "controller") { it.pass(200); it.switch.controllerFailed("crash") }
            failed("the window never showed", "no_scene", limit, "timeout") { it.switch.controllerReady(); it.pass(60000) }
            failed("Android refused it", "no_window", (TvSwitch.TRIES - 1) * TvSwitch.TRY_MS, "refused") { it.refuses = 1000; it.switch.controllerReady(); it.pass(60000) }
            failed("Android closed it each time", "no_window", (TvSwitch.TRIES - 1) * TvSwitch.TRY_MS, "refused") {
                it.switch.controllerReady(); repeat(TvSwitch.TRIES) { _ -> it.switch.windowGone("cancelled"); it.pass(TvSwitch.TRY_MS) }
            }
            failed("the game stayed where it was", "no_move", 0, "open") { it.moves = false; it.switch.controllerReady(); it.switch.windowUp() }
            failed("unplugged on the way", "gone", 50, "gone") { it.pass(50); it.screens() }
            failed("and its window heard first", "gone", 50, "gone") { it.pass(50); it.switch.controllerReady(); it.switch.windowGone("the screen is gone", tvGone = true); it.screens() }
        }
        // refused until the player's time is up
        val late = move(true); late.refuses = 1000; late.pass(4000); late.switch.controllerReady(); late.pass(60000); assertEquals("no_window", late.why); assertEquals(TvSwitch.ASKED_MS, late.ms)
        // nothing to move to, and a page that is not up
        val none = Phone(); none.ready(); none.switch.use(true); assertEquals("not_ready", none.why); assertEquals("player", none.by); assertEquals(0L, none.ms); assertEquals(listOf("front", "asked"), none.steps)
        val early = Phone(); early.screens(cable); early.switch.use(true); assertEquals("not_ready", early.why); assertEquals("cable", early.reports.last().getString("link"))
    }

    /** Somebody changed their mind, or the page went: nothing went wrong. */
    @Test fun aMoveThatWasCalledOffIsNotAFailure() {
        for ((what, go) in mapOf<String, (Phone) -> Unit>(
            "cancelled" to { it.switch.use(false) }, "something covers the phone" to { it.switch.front(false) }, "left" to { it.switch.background() },
            "locked, and the TV went off first" to { it.locked = true; it.screens(cable.copy(on = false)) }, "another page" to { it.switch.page(null) },
            "a crash" to { it.switch.pageEnded() }, "the app itself is on the TV now" to { it.screens(own = 2) })) {
            val p = Phone(); p.ready(); p.screens(cable); p.pass(TvSwitch.SETTLE_MS); p.switch.controllerReady(); go(p); p.pass(1)
            assertFalse(what, p.onTv); assertTrue("$what: ${p.failures}", p.failures.isEmpty() && p.reports.none { it.has("why") })
        }
        // the page that asked goes on waiting: the other TV gets the game
        val p = Phone(); p.ready(); p.screens(air); p.pass(TvSwitch.SETTLE_MS); p.switch.use(true); p.screens(cable); assertTrue(p.failures.isEmpty()); p.arrive(); assertTrue(p.onTv)
        val q = Phone(); q.ready(); q.screens(air); q.pass(TvSwitch.SETTLE_MS); q.screens(cable); assertEquals("no one waits for this one", "gone", q.why); q.arrive(); assertTrue(q.onTv)
    }

    @Test fun whyTheGameCameBack() {
        fun back(what: String, why: String?, go: (Phone) -> Unit) {
            val p = Phone(); p.ready("race"); p.screens(cable); p.arrive(); p.pass(60000); val n = p.reports.size; go(p)
            val home = p.reports[n]
            assertFalse(what, p.onTv); assertEquals(what, "device", home.getString("using")); assertEquals(what, why, home.opt("why"))
            assertTrue("$what: once", p.reports.drop(n + 1).none { it.has("why") || it.has("steps") })
            if (why != "controller") { assertFalse(what, home.has("failed")); assertFalse(what, home.has("by")) }
        }
        back("the button on the phone", "play_here") { it.switch.use(false, here = true) }
        back("the page asked", "game") { it.switch.use(false) }
        back("unplugged", "lost") { it.screens() }
        back("its window heard first", "lost") { it.switch.windowGone("the screen is gone", tvGone = true); it.screens() }
        back("unplugged with the shade down", "lost") { it.switch.front(false); it.screens() }
        back("back again with the same id", "lost") { it.switch.windowGone("connected anew", tvGone = true); it.screens(cable) }
        back("another TV in its place", "lost") { it.screens(air) }
        back("switched off, and still in the list", "lost") { it.screens(cable.copy(on = false)) }
        back("left", "background") { it.switch.front(false); it.switch.background(); it.screens() }
        back("left, and the window went before the app heard", "background") { it.switch.front(false); it.switch.windowGone("stopped"); it.switch.background() }
        back("locked, and the TV went off first", "background") { it.locked = true; it.screens(cable.copy(on = false)); it.switch.background() }
        back("locked, which ended the connection", "background") { it.locked = true; it.switch.windowGone("the screen is gone", tvGone = true); it.screens(); it.switch.background() }
        back("the system closed the window, with the TV and the player still there: it does not say why", "closed") { it.switch.windowGone("cancelled") }
        back("the app itself is on the TV now", null) { it.screens(own = 2) }
        back("the controller broke", "controller") { it.switch.controllerFailed("crash") }
        back("the page crashed", "page_ended") { it.switch.pageEnded() }
        val old = Phone(); old.ready(); old.screens(cable); old.pass(TvSwitch.SETTLE_MS); old.switch.controllerReady(); old.switch.windowUp(); old.pass(60000)
        assertEquals("a page without controls", "controller", old.why); assertTrue(old.failed); assertEquals(listOf("open", "moved", "timeout", "controller", "home"), old.steps!!.takeLast(5))
    }

    @Test fun theTrailOfALostTv() {
        val p = Phone(); p.ready("race"); p.screens(cable); p.pass(TvSwitch.SETTLE_MS); p.refuses = 3; p.switch.controllerReady(); p.pass(3 * TvSwitch.TRY_MS); p.switch.windowUp(); p.switch.controls()
        p.pass(1000); p.screens(cable.copy(w = 1280, h = 720)); p.pass(1000); p.switch.front(false); p.pass(1000); p.switch.windowGone("the screen is gone", tvGone = true)
        assertEquals(listOf("front", "found", "auto", "ready", "opening", "refused", "open", "moved", "resized", "behind", "gone", "home"), p.steps)
        assertEquals("before now", listOf(4000L, 4000L, 3750L, 3750L, 3750L, 3750L, 3000L, 3000L, 2000L, 1000L, 0L, 0L), p.ago)
        // the list of screens says it again: no second step, and nothing that has been told
        p.screens(); p.screens(cable.copy(id = 7)); p.switch.use(true); p.switch.controllerReady(); p.switch.windowUp(); p.switch.controls(); p.switch.page(null); p.switch.page("race"); p.pass(1000); p.screens()
        assertEquals(listOf("found", "asked", "ready", "opening", "open", "moved", "page_ended", "gone", "home"), p.steps)
        repeat(30) { p.switch.front(true); p.switch.front(false) }
        p.switch.use(true); assertEquals("the last 20", 20, p.steps!!.size); assertEquals(listOf("behind", "asked"), p.steps!!.takeLast(2))
        val same = Phone(); same.ready(); same.screens(cable); same.arrive()
        same.switch.windowGone("connected anew", tvGone = true); same.screens(cable); same.pass(TvSwitch.RETURN_MS); same.switch.controllerReady(); same.switch.windowUp(); same.switch.controls(); same.screens()
        assertEquals("the same id", listOf("found", "auto", "ready", "opening", "open", "moved", "gone", "home"), same.steps)
    }

    // ---- what goes over to the controller, and back ----

    @Test fun onlyKnownControlsReachTheController() {
        val ok = JSONObject().put("mode", "race").put("item", "boost").put("racer", "elon").put("rank", 3).put("gasLeft", true).put("rolls", JSONArray(listOf("coin", "boost"))).put("say", "Boost").put("other", 1)
        val got = TvControls.of(ok)!!
        assertEquals("race", got.getString("mode")); assertEquals("classic", got.getString("handling")); assertEquals(3, got.getInt("rank")); assertFalse(got.has("other"))
        fun bad(key: String, value: Any) = assertNull("$key $value", TvControls.of(JSONObject(ok.toString()).put(key, value)))
        bad("mode", "x"); bad("handling", "x"); bad("item", "../a"); bad("item", 1); bad("rank", 1.5); bad("rank", 100); bad("gasLeft", 1); bad("rolls", JSONArray(listOf("A b"))); bad("say", "x".repeat(257))
        assertNull(TvControls.of(JSONObject()))
        assertEquals("up", TvControls.input(JSONObject().put("action", "up"))!!.getString("action")); assertNull(TvControls.input(JSONObject().put("action", "eval")))
        val d = TvControls.input(JSONObject().put("steer", 9).put("gas", true).put("extra", "x"))!!
        assertEquals(1.0, d.getDouble("steer"), 0.0); assertTrue(d.getBoolean("gas")); assertFalse(d.getBoolean("fire")); assertFalse(d.has("extra"))
        assertNull(TvControls.input(JSONObject()))
    }
}
