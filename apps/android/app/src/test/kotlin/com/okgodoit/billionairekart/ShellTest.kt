package com.okgodoit.billionairekart

import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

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
        override fun stopped(on: Boolean) { stoppedScreen += on }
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

    @Test fun leavingTheAppStopsTheClock() {
        val f = Fake(); val v = versions(); val s = Shell(v, "", f)
        s.start(); s.onBackground(); f.advance(3_600_000); assertEquals('3', v.now); assertEquals(1, f.loads.size)
    }

    @Test fun crashesHaveAnEnd() {
        val f = Fake(); val v = versions(fresh = false); val s = Shell(v, "", f)
        fun up() { s.onMessage("app.boot"); s.onMessage("app.ready") }
        s.onNetwork(false); s.start(); up()
        repeat(3) { assertTrue(s.onRendererGone()); up(); assertEquals('2', v.now) }
        assertTrue(s.onRendererGone()); up(); assertEquals('1', v.now)
        assertFalse(s.onRendererGone()); assertEquals(Shell.Phase.STOPPED, s.phase); assertEquals(listOf(true), f.stoppedScreen)
        s.onForeground(1); assertEquals('2', v.now); assertEquals(listOf(true, false), f.stoppedScreen)
    }

    @Test fun aNewerVersionLoadsOnAMenuAfterALongTimeAwayAndWhenAsked() {
        val f = Fake(); val v = versions(fresh = false); val s = Shell(v, "", f)
        s.onNetwork(false); s.start(); s.onMessage("app.ready"); s.lastScreen = "main"
        assertFalse(s.use {}); s.onForeground(3_600_000); assertEquals(1, f.loads.size)
    }
}
