package com.okgodoit.billionairekart

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** What went wrong waits for a page, goes without one, says how the run before ended, and keeps to the player's switch. */
class ProblemLogTest {
    @get:Rule val folder = TemporaryFolder()
    private val posts = ArrayList<JSONObject>()
    private var status = 500
    private var timer: (() -> Unit)? = null

    private fun start(disk: (() -> Unit) -> Unit = { it() }) = ProblemLog(folder.root, disk = disk, after = { _, fn -> timer = fn; { timer = null } },
        post = { text, done -> posts.add(JSONObject(text)); done(status) }, facts = { JSONObject().put("os", "android").put("build", "fffffff").put("version", "1.2.0") }, now = { 5_000 })
    private fun kinds(l: ProblemLog) = l.pending().let { a -> (0 until a.length()).map { i -> a.getJSONObject(i).let { it.getString("kind") + if (it.optBoolean("away")) " away" else "" } } }

    @Test fun waitsForAPageAndGoesWithoutOne() {
        val a = start()
        a.state("active")
        a.onCommand("problems.trail", JSONObject().put("text", "{\"v\":1}"))
        assertNull("a page that goes on is nobody's past", a.lastTrail)
        a.pageEnded(JSONObject().put("reason", "crashed"))
        assertEquals("{\"v\":1}", a.lastTrail)
        a.crashing(IllegalStateException("boom"))
        val b = start()
        assertEquals("active", b.lastState)
        b.lookBack(Exits.read(4_000, 3, 0, visible = true, emptyMap()), recorded = true)
        assertEquals(listOf("page_ended", "app_crash", "page_ended"), kinds(b))
        timer!!()
        assertEquals("a server that fails gets them again", 3, b.pending().length())
        status = 204
        b.send()
        assertEquals(0, b.pending().length())
        val list = posts.takeLast(3).map { it.getJSONArray("list").getJSONObject(0) }
        assertEquals(listOf("crash", "app_problem", "crash"), list.map { it.getString("n") })
        assertEquals("memory", list[2].getJSONObject("p").getString("reason"))
        b.state("background")
        val c = start()
        c.lookBack(Exits.read(4_000, 3, 0, visible = true, emptyMap()), recorded = true)
        assertEquals("an end that was told is not told again", emptyList<String>(), kinds(c))
        c.onCommand("problems.sharing", JSONObject().put("on", false))
        c.note("app_hang")
        assertEquals(emptyList<String>(), kinds(start()))
        assertNull(start().lastTrail)
    }

    @Test fun anEarlierRunWithoutSystemExitRecordsIsInTheFirstSnapshotUnlessOptedOut() {
        start().state("active")
        val log = start()
        log.lookBack(null, recorded = false)
        assertEquals(listOf("page_ended"), kinds(log))
        log.onCommand("problems.sharing", JSONObject().put("on", false))
        val off = start()
        assertFalse(off.sharing)
        off.lookBack(null, recorded = false)
        off.onCommand("problems.trail", JSONObject().put("text", "private"))
        off.pageEnded(JSONObject())
        off.crashing(IllegalStateException("private"))
        off.send()
        assertTrue(posts.isEmpty())
        assertEquals(emptyList<String>(), kinds(start()))
        assertNull(start().lastTrail)
    }

    @Test fun aRestartOfTheAppsOwnIsNoCrash() {
        val killed = Exits.read(4_000, 2, 9, visible = true, emptyMap())
        for (recorded in listOf(true, false)) {
            val a = start()
            a.state("active")
            a.note("reloaded", JSONObject().put("message", "").put("reason", "webgl"))
            a.restarting()
            a.state("inactive"); a.state("background"); a.state("active") // left and come back on the way out
            val b = start()
            b.lookBack(null, recorded) // Android may write its record later
            assertEquals(listOf("reloaded", "page_ended away"), kinds(b))
            assertEquals("webgl", b.pending().getJSONObject(0).getString("reason"))
            b.onCommand("problems.taken", JSONObject().put("ids", JSONArray(listOf(0, 1).map { b.pending().getJSONObject(it).getString("id") })))
            b.state("active")
            val c = start()
            c.lookBack(killed.takeIf { recorded }, recorded)
            assertEquals("the next end counts again, that one never", if (recorded) emptyList() else listOf("page_ended"), kinds(c))
            c.onCommand("problems.sharing", JSONObject().put("on", false)); c.onCommand("problems.sharing", JSONObject().put("on", true))
        }
    }

    @Test fun originalRaceAndBuildSurviveAnUpdateAndRetryWithoutErrorText() {
        val a = start()
        a.onCommand("problems.trail", JSONObject().put("text", """{
            "v":{"build":"abc0123","app_version":"1.0.0","room":"PRIVATE"},"doing":"building","step":"shaders",
            "track":"datacenter","online":true,"mem":{"textures":42,"detail":"PRIVATE"},"most":{"heap":200},"steps":[[123,"PRIVATE"]]
        }"""))
        a.pageEnded(JSONObject().put("reason", "crashed").put("screen", "PRIVATE"))
        a.onCommand("problems.trail", JSONObject().put("text", ""))
        val id = a.pending().getJSONObject(0).getString("id")
        status = 413
        a.send()
        assertEquals(1, start().pending().length())
        val b = start()
        b.note("start_failed", JSONObject().put("message", "app.bootFailed module PRIVATE"))
        b.crashing(IllegalStateException("PRIVATE"))
        val c = start()
        assertFalse(c.pending().toString().contains("PRIVATE"))
        status = 204
        c.send()
        assertEquals(0, start().pending().length())
        val retry = posts[1].getJSONArray("list").getJSONObject(0)
        assertEquals(id, retry.getString("id"))
        val p = retry.getJSONObject("p")
        assertEquals(listOf("building", "shaders", "datacenter"), listOf("doing", "step", "track").map { p.getString(it) })
        assertEquals(true, p.getBoolean("online"))
        assertEquals(42, p.getJSONObject("mem").getInt("textures"))
        assertEquals(200, p.getJSONObject("most").getInt("heap"))
        assertEquals("abc0123", posts[1].getJSONObject("app").getString("build"))
        assertEquals("1.0.0", posts[1].getJSONObject("app").getString("version"))
        assertFalse(posts.toString().contains("PRIVATE"))
        assertEquals("IllegalStateException", posts.last().getJSONArray("list").getJSONObject(0).getJSONObject("p").getString("message"))
    }

    @Test fun queuedWritesNeverReplaceTheLastCrash() {
        val writes = mutableListOf<() -> Unit>()
        val a = start { writes.add(it) }
        a.note("start_failed")
        a.crashing(IllegalArgumentException("PRIVATE"))
        writes.forEach { it() }
        assertEquals(listOf("start_failed", "app_crash"), kinds(start()))
    }

    @Test fun whatAndroidSaysOfAnEnd() {
        fun end(reason: Int, visible: Boolean = true) = Exits.read(1, reason, 9, visible, emptyMap()).let { (if (it.away) "away " else "") + it.sure + " " + it.reason }
        assertEquals(listOf("certain crash", "certain native crash", "certain not responding", "certain memory", "away certain memory", "likely signal 9", "away certain normal", "away certain normal"),
            listOf(end(4), end(5), end(6), end(3), end(3, false), end(2), end(10), end(16)))
        assertEquals("#00 pc 0f0a libfoo.so", Exits.stack("backtrace:\n  #00 pc 0f0a  /home/PRIVATE/libfoo.so (PRIVATE)\n at /home/PRIVATE"))
        assertEquals("at android.os.MessageQueue.nativePollOnce(Native method)\nat com.okgodoit.X.y(X.kt:3)",
            Exits.stack("----- pid 1 -----\n\"main\" prio=5 tid=1 Native\n  | group=\"main\"\n  at android.os.MessageQueue.nativePollOnce(Native method)\n  at com.okgodoit.X.y(X.kt:3)\n\n\"other\" prio=5\n  at a.b(C)"))
    }
}
