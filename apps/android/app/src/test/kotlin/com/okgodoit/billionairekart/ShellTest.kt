package com.okgodoit.billionairekart

import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** What the WebView loads: always something that can play, and never in circles (docs/native/offline-updates.md). */
class ShellTest {
    private class Fake : Shell.Effects {
        var t = 0L
        val loads = mutableListOf<String>()
        val timers = mutableListOf<Triple<Long, () -> Unit, BooleanArray>>()
        val stoppedScreen = mutableListOf<Boolean>()
        override fun now() = t
        override fun load(url: String, changed: Boolean) { loads += url }
        override fun after(ms: Long, fn: () -> Unit): () -> Unit {
            val cancelled = BooleanArray(1)
            timers += Triple(t + ms, fn, cancelled)
            return { cancelled[0] = true }
        }
        /** Every restart of the app: "asked", "by itself", or "refused". */
        val restarts = mutableListOf<String>()
        var mayRestart = true
        override var front = true
        val problems = mutableListOf<String>()
        override fun stopped(on: Boolean) { stoppedScreen += on }
        override fun restart(asked: Boolean): Boolean = (asked || mayRestart).also { restarts += if (asked) "asked" else if (it) "by itself" else "refused" }
        override fun problem(kind: String, message: String, reason: String?) { problems += "$kind $reason" }
        override fun log(message: String) {}
        fun advance(ms: Long) {
            val end = t + ms
            while (true) {
                val due = timers.filter { !it.third[0] && it.first <= end }.minByOrNull { it.first } ?: break
                timers.remove(due); t = maxOf(t, due.first); due.second()
            }
            t = end
        }
    }

    private val dir: File = File.createTempFile("bk-shell", "").also { it.delete(); it.mkdirs() }
    @After fun tidy() { dir.deleteRecursively() }
    private fun bundle(c: Char, at: Int) = JSONObject().put("v", 1).put("sha", c.toString().repeat(40)).put("at", at).put("contract", 1).put("race", "aaaaaaaa")
        .put("files", JSONObject().put("index.html", JSONArray(listOf(GameVersions.sha256(ByteArray(0)), 0)))).toString()

    /** The shipped copy `1` and downloads `good` (2) and, if [fresh], `next` (3), all with the same one file. */
    private fun versions(fresh: Boolean = true): GameVersions {
        for ((c, at) in listOf('2' to 200, '3' to 300)) File(dir, "${c.toString().repeat(40)}.json").writeText(bundle(c, at))
        fun kept(c: Char) = JSONObject().put("sha", c.toString().repeat(40))
        File(dir, "state.json").writeText(JSONObject().put("v", 1).put("shipped", "1".repeat(40)).put("good", kept('2')).put("next", if (fresh) kept('3') else JSONObject.NULL).toString())
        return GameVersions(bundle('1', 100), dir, "https://site", true, { it() }, {})
    }

    @Test fun aKeptVersionLoadsOnlyWhenAsked() {
        versions(fresh = false) // on disk: the usual ones, and a kept one from before
        val state = File(dir, "state.json"); File(dir, "${"2".repeat(40)}.json").let { it.writeText(it.readText().replace("aaaaaaaa", "bbbbbbbb")) }
        File(dir, "${"5".repeat(40)}.json").writeText(bundle('5', 50).replace("aaaaaaaa", "cccccccc"))
        state.writeText(JSONObject(state.readText()).put("kept", JSONObject().put("sha", "5".repeat(40)).put("race", "cccccccc")).toString())
        val f = Fake(); val v = GameVersions(bundle('1', 100), dir, "https://site", true, { it() }, {}); val s = Shell(v, "", f)
        fun up() { s.onMessage("app.boot"); s.onMessage("app.ready") }
        fun get(race: String = "cccccccc") = CountDownLatch(1).let { done -> v.update(true, race, { _, _ -> }) { done.countDown() }; assertTrue(done.await(10, TimeUnit.SECONDS)) }
        s.onNetwork(false); s.start(); up(); assertEquals('2', v.now)
        get(); assertTrue(s.use {}); up(); assertEquals('5', v.now) // asked for
        assertTrue(s.use {}); up(); assertEquals('2', v.now); assertFalse(s.use {}) // and left again
        get(); s.use {}; up(); s.onRendererGone(); up(); assertEquals('2', v.now) // a crash
        get(); s.onRendererGone(); up(); assertEquals('2', v.now) // ready, but the page never went
        get(); s.use {}; assertEquals('5', v.now); f.advance(Shell.BOOT_MS); assertEquals('2', v.now) // it does not start
        // the kept version is the copy the app came with: the usual one is there to fall back to, so it is on the clock too
        for (go in listOf<() -> Unit>({ f.advance(Shell.BOOT_MS) }, { s.onMessage("app.bootFailed", "module x") }, { s.onRendererGone() })) {
            up(); get("aaaaaaaa"); s.use {}; assertEquals('1', v.now); go(); assertEquals('2', v.now)
        }
        // and if that has gone meanwhile, it is the last resort again, and never loads itself over and over
        up(); get("aaaaaaaa"); s.use {}; File(dir, "${"2".repeat(40)}.json").delete()
        f.advance(Shell.BOOT_MS); assertEquals('1', v.now); val n = f.loads.size; f.advance(3_600_000); assertEquals(n, f.loads.size)
    }

    private val GameVersions.now get() = running.sha.first()

    @Test fun aVersionThatStartsIsLeftAlone() {
        val f = Fake(); val v = versions(); val s = Shell(v, "", f)
        s.onNetwork(false) // no checks in this test
        s.start(); f.advance(9_000); s.onMessage("app.boot"); f.advance(50_000); s.onMessage("app.ready"); f.advance(3_600_000)
        assertEquals(listOf(Origins.BUNDLED + "/"), f.loads); assertEquals('3', v.now); assertEquals(Shell.Phase.READY, s.phase)
    }

    @Test fun oneThatDoesNotStartIsDroppedWhateverTheReason() {
        val reasons = listOf<(Shell, Fake) -> Unit>(
            { _, f -> f.advance(Shell.BOOT_MS) }, { s, f -> s.onMessage("app.boot"); f.advance(Shell.READY_MS) },
            { s, _ -> s.onMessage("app.bootFailed") }, { s, _ -> s.onRendererGone() }, { s, _ -> s.onMainFrameError("-6") })
        for (go in reasons) {
            val f = Fake(); val v = versions(); val s = Shell(v, "", f)
            s.start(); assertEquals('3', v.now); go(s, f); assertEquals('2', v.now); go(s, f); assertEquals('1', v.now)
            f.advance(3_600_000); s.onMessage("app.bootFailed"); assertEquals(3, f.loads.size) // the shipped copy is never given up on
        }
    }

    private fun tries() = JSONObject(File(dir, "state.json").readText()).getJSONObject("next").optInt("tries")

    @Test fun whileTheAppIsAwayNothingIsHeldAgainstAVersion() {
        val f = Fake(); val v = versions(); val s = Shell(v, "", f)
        s.onNetwork(false); s.start(); assertEquals(1, tries())
        s.onBackground(); f.advance(3_600_000); assertEquals('3', v.now); assertEquals(1, f.loads.size); assertEquals(0, tries())
        s.onMessage("app.boot"); f.advance(3_600_000); assertEquals(1, f.loads.size) // it got that far in the background: still no clock
        s.onRendererGone(crashed = false); assertEquals(1, f.loads.size) // the system took it: the same one again, on return
        s.onForeground(1000); assertEquals('3', v.now); assertEquals(2, f.loads.size); assertEquals(1, tries())
        // still loading on return: the clock starts over
        s.onMessage("app.boot"); s.onBackground(); s.onForeground(1000); assertEquals(1, tries()); f.advance(Shell.READY_MS - 1); assertEquals('3', v.now)
        f.advance(1); assertEquals('2', v.now)
    }

    @Test fun oneTheSystemTakesBackInFrontIsStartedAgainWithAnEnd() {
        val f = Fake(); val v = versions(fresh = false); val s = Shell(v, "", f)
        s.onNetwork(false); s.start()
        repeat(3) { s.onRendererGone(crashed = false); assertEquals('2', v.now) }
        s.onRendererGone(crashed = false); assertEquals('1', v.now)
    }

    @Test fun aStartWithoutAPictureIsNotHeldAgainstTheVersion() {
        val f = Fake(); val v = versions(); val s = Shell(v, "", f)
        s.onNetwork(false); s.start(); s.onMessage("app.boot"); assertEquals(1, tries())
        s.onMessage("app.bootFailed", "webgl "); assertEquals(listOf("by itself"), f.restarts); assertEquals(0, tries())
        f.advance(3_600_000); s.onMessage("app.bootFailed", "webgl "); s.onMessage("app.graphicsLost") // nothing more from this page counts
        assertEquals(1, f.loads.size); assertEquals(1, f.restarts.size); assertEquals(emptyList<String>(), f.problems)
        // the new process picks the same version, has no picture either, and asks
        val g = Fake().apply { mayRestart = false }; val w = GameVersions(bundle('1', 100), dir, "https://site", true, { it() }, {}); val t = Shell(w, "", g)
        t.start(); assertEquals('3', w.now); t.onMessage("app.boot"); t.onMessage("app.bootFailed", "webgl ")
        assertEquals(listOf(true), g.stoppedScreen); assertEquals(listOf("stopped webgl"), g.problems); assertEquals('3', w.now); assertEquals(0, tries())
    }

    @Test fun aLostPictureStartsTheAppAgainOrAsks() {
        val f = Fake().apply { mayRestart = false }; val v = versions(fresh = false); val s = Shell(v, "", f)
        s.onNetwork(false); s.start(); s.onMessage("app.boot"); s.onMessage("app.ready")
        s.onMessage("app.graphicsLost"); assertEquals(listOf("refused"), f.restarts); assertEquals(listOf(true), f.stoppedScreen)
        assertFalse(s.onRendererGone()); assertEquals(listOf(true, true), f.stoppedScreen) // still said, over the fresh WebView
        assertTrue(s.restartAfterStop("Reload")); assertEquals("asked", f.restarts.last()) // no page of this process would do
        s.onBackground(); s.onForeground(1000); s.onFront(); assertEquals("refused", f.restarts.last())
        f.mayRestart = true; s.onBackground(); s.onForeground(1_000_000); s.onFront(); assertEquals("by itself", f.restarts.last())
        assertEquals(1, f.loads.size); assertEquals(listOf("stopped webgl"), f.problems); assertEquals('2', v.now)
    }

    @Test fun aPictureLostOffTheScreenWaitsForThePlayer() {
        val f = Fake(); val s = Shell(versions(), "", f)
        s.onNetwork(false); s.start(); s.onMessage("app.boot"); f.front = false; s.onBackground(); assertEquals(0, tries())
        s.onMessage("app.bootFailed", "webgl "); f.advance(3_600_000); assertEquals(emptyList<String>(), f.restarts); assertEquals(0, tries())
        s.onForeground(1000); f.front = true; s.onFront(); assertEquals(listOf("by itself"), f.restarts); assertEquals(1, f.loads.size)
        // just left, and Android has not said so yet
        val g = Fake(); val t = Shell(versions(), "", g); t.start(); t.onMessage("app.ready"); g.front = false
        t.onMessage("app.graphicsLost"); t.onBackground(); assertEquals(emptyList<String>(), g.restarts)
    }

    @Test fun theAppStartsItselfAgainAtMostOnceInTenMinutes() {
        var t = 1_000_000_000L
        fun may(at: File = dir) = Restarts(at) { t }.may() // every start of the app reads it anew
        assertTrue(may()); assertFalse(may())
        t += Restarts.GAP_MS - 1; assertFalse(may()); t += 1; assertTrue(may()); assertFalse(may())
        t -= 3_600_000; assertTrue("a clock that was set back", may()); assertFalse(may())
        assertFalse("what cannot be written down is not done", may(File(dir, "a file").apply { writeText("") }))
    }

    @Test fun crashesHaveAnEnd() {
        val f = Fake(); val v = versions(fresh = false); val s = Shell(v, "", f)
        fun up() { s.onMessage("app.boot"); s.onMessage("app.ready") }
        s.onNetwork(false); s.start(); up()
        repeat(3) { assertTrue(s.onRendererGone()); up(); assertEquals('2', v.now) }
        assertTrue(s.onRendererGone()); up(); assertEquals('1', v.now)
        assertFalse(s.onRendererGone()); assertEquals(Shell.Phase.STOPPED, s.phase); assertEquals(listOf(true), f.stoppedScreen)
        s.onForeground(1); up(); assertEquals('1', v.now); assertEquals(listOf(true, false), f.stoppedScreen)
        // and it stays with a copy that works, at the next launch too
        val next = GameVersions(bundle('1', 100), dir, "https://site", true, { it() }, {}); assertEquals('1', next.pick().sha.first())
    }

    @Test fun crashesOfLongAgoAreForgotten() { // when the page asks for a version, and on a return to the front
        for (back in listOf<(Shell) -> Unit>({}, { it.onForeground(1) })) {
            val f = Fake(); val v = versions(fresh = false); val s = Shell(v, "", f)
            fun up() { s.onMessage("app.boot"); s.onMessage("app.ready") }
            s.onNetwork(false); s.start(); up(); repeat(3) { s.onRendererGone(); up() }; assertEquals('2', v.now)
            back(s); v.loading(v.shipped); assertTrue(s.use {}); up(); assertEquals('2', v.now); s.onRendererGone(); assertEquals('2', v.now)
        }
    }

    @Test fun onlyAnIdleMenuCanRestartForAnUpdate() {
        val s = Shell(versions(), "", Fake())
        s.onNetwork(false); s.start(); s.lastScreen = "title"
        assertFalse(s.onMenu)
        s.onMessage("app.ready"); assertTrue(s.onMenu)
        for (screen in listOf("race", "pause", "online", "onlinePause", "results", "options")) {
            s.lastScreen = screen; s.onBackground()
            assertFalse(screen, s.onMenu)
            s.onForeground(1000); assertFalse(screen, s.onMenu)
        }
        s.lastScreen = "main"; assertTrue(s.onMenu)
        s.onRendererGone(); assertFalse(s.onMenu)
    }

    @Test fun aNewerVersionLoadsOnAMenuAfterALongTimeAwayAndWhenAsked() {
        val f = Fake(); val v = versions(fresh = false); val s = Shell(v, "", f)
        s.onNetwork(false); s.start(); s.onMessage("app.ready"); s.lastScreen = "main"
        assertFalse(s.use {}); s.onForeground(3_600_000); assertEquals(1, f.loads.size)
    }
}
