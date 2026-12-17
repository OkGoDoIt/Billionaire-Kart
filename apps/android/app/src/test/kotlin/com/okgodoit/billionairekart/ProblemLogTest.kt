package com.okgodoit.billionairekart

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** What went wrong waits for a page, goes without one, says how the run before ended, and keeps to the player's switch. */
class ProblemLogTest {
    @get:Rule val folder = TemporaryFolder()
    private val posts = ArrayList<JSONObject>()
    private var status = 500
    private var timer: (() -> Unit)? = null

    private fun start() = ProblemLog(folder.root, disk = { it() }, after = { _, fn -> timer = fn; { timer = null } },
        post = { text, done -> posts.add(JSONObject(text)); done(status) }, facts = { JSONObject().put("os", "android") }, now = { 5_000 })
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
        val list: JSONArray = posts.last().getJSONArray("list")
        assertEquals(listOf("crash", "app_problem", "crash"), (0..2).map { list.getJSONObject(it).getString("n") })
        assertEquals("memory", list.getJSONObject(2).getJSONObject("p").getString("reason"))
        b.state("background")
        val c = start()
        c.lookBack(Exits.read(4_000, 3, 0, visible = true, emptyMap()), recorded = true)
        assertEquals("an end that was told is not told again", emptyList<String>(), kinds(c))
        c.onCommand("problems.sharing", JSONObject().put("on", false))
        c.note("app_hang")
        assertEquals(emptyList<String>(), kinds(start()))
        assertNull(start().lastTrail)
    }

    @Test fun whatAndroidSaysOfAnEnd() {
        fun end(reason: Int, visible: Boolean = true) = Exits.read(1, reason, 9, visible, emptyMap()).let { (if (it.away) "away " else "") + it.sure + " " + it.reason }
        assertEquals(listOf("certain crash", "certain native crash", "certain not responding", "certain memory", "away certain memory", "likely signal 9", "away certain normal", "away certain normal"),
            listOf(end(4), end(5), end(6), end(3), end(3, false), end(2), end(10), end(16)))
        assertEquals("at android.os.MessageQueue.nativePollOnce(Native method)\nat com.okgodoit.X.y(X.kt:3)",
            Exits.stack("----- pid 1 -----\n\"main\" prio=5 tid=1 Native\n  | group=\"main\"\n  at android.os.MessageQueue.nativePollOnce(Native method)\n  at com.okgodoit.X.y(X.kt:3)\n\n\"other\" prio=5\n  at a.b(C)"))
    }
}
