package com.okgodoit.billionairekart

import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * The copies of the game on the device (docs/native/offline-updates.md), the same cases as
 * `apps/desktop/test/versions.test.js`: what must never happen is an app that cannot play, or a version put together
 * from two.
 */
class GameVersionsTest {
    private class Build(c: Char, at: Int, changed: Map<String, String> = emptyMap(), contract: Int = 1) {
        val sha = c.toString().repeat(40)
        val files = mapOf("index.html" to "<html>", "src/main.js" to "one", "assets/a.webp" to "pic") + changed
        val bundle: String = JSONObject().put("v", 1).put("sha", sha).put("at", at).put("contract", contract).put("race", "aaaaaaaa")
            .put("files", JSONObject(files.mapValues { JSONArray(listOf(GameVersions.sha256(it.value.toByteArray()), it.value.length)) })).toString()
    }

    private val home: File = File.createTempFile("bk-versions", "").also { it.delete(); it.mkdirs() }
    private val game = File(home, "game")
    private var app = Build('1', 100)
    private val two = Build('2', 200, mapOf("src/main.js" to "two", "src/new.js" to "new", "assets/a.webp" to "PIC"))
    @Volatile private var site: Build? = null
    @Volatile private var alter: ((String, String?) -> String?)? = null
    private val asked = LinkedBlockingQueue<String>()

    private var time = 1_000_000_000_000L

    @After fun tidy() { home.deleteRecursively() }

    private fun launch(enabled: Boolean = true) = GameVersions(app.bundle, game, "https://site", enabled, { it() }, {}, { time }).also { v ->
        v.fetch = { name, max, stopped ->
            val path = name.substringBefore('?')
            asked += path
            if (stopped()) throw IOException("stopped")
            val plain = site?.let { if (path == "version.txt") it.sha + "\n" else if (path == "bundle.json") it.bundle else it.files[path] }
            (if (alter == null) plain else alter!!(path, plain))?.toByteArray()?.takeIf { it.size <= max } ?: throw IOException("network")
        }
    }
    /** A launch that reaches the title. */
    private fun boot() = launch().also { v -> v.pick().let { v.loading(it); v.booted(it) } }
    private fun read(v: GameVersions, path: String = "src/main.js"): String? = when (val at = if (v.running.downloaded) v.running.found!![path] else path) {
        is File -> at.readText()
        is String -> app.files[at]
        else -> null
    }
    private fun GameVersions.go(online: Boolean = false): String {
        val answer = LinkedBlockingQueue<String>()
        update(online, { _, _ -> }) { answer += it }
        return answer.poll(20, TimeUnit.SECONDS) ?: "no answer"
    }

    @Test fun anUpdateIsTheChangedFilesAndThenNeedsNoNetwork() {
        var v = boot()
        assertEquals("failed", v.go())
        site = two
        assertEquals("ready", v.go())
        assertEquals(listOf("assets/a.webp", "src/main.js", "src/new.js"), asked.filter { '/' in it }.sorted())
        assertEquals("one", read(v)) // the running page keeps its own files
        site = null
        repeat(2) {
            v = boot()
            assertEquals(listOf("two", "new", "PIC", "<html>", null), listOf("src/main.js", "src/new.js", "assets/a.webp", "index.html", "../state.json").map { read(v, it) })
        }
    }

    @Test fun whateverInterruptsAnUpdateTheGameBeforeItPlays() {
        val troubles = mapOf<String, (String, String?) -> String?>(
            "dropped" to { p, b -> if (p == "src/new.js") null else b },
            "changed" to { p, b -> if (p == "src/new.js") "bad" else b },
            "sign-in page" to { _, _ -> "<html>Welcome</html>" },
            "sign-in page later" to { p, b -> if (p == "version.txt") b else "<html>Welcome</html>" },
        )
        for ((what, trouble) in troubles) {
            game.deleteRecursively()
            site = two
            alter = trouble
            assertEquals(what, "failed", boot().go(online = true))
            assertEquals(what, "one", read(boot()))
            alter = null
            asked.clear()
            assertEquals(what, "ready", boot().go())
            if (!what.startsWith("sign")) assertFalse("$what: files already here are not fetched again", "src/main.js" in asked)
            assertEquals(what, "two", read(boot()))
        }
    }

    @Test fun aRaceStopsADownloadAndOnlineTakesOverAQuietOne() {
        site = two
        val held = CountDownLatch(1)
        alter = { p, b -> if (p == "src/new.js") held.await(20, TimeUnit.SECONDS); b }
        val v = boot()
        val quiet = LinkedBlockingQueue<String>()
        v.update(false, { _, _ -> }) { quiet += it }
        Thread.sleep(100)
        assertTrue(v.stop())
        held.countDown()
        assertEquals("failed", quiet.poll(20, TimeUnit.SECONDS))
        assertEquals("one", read(boot()))
        assertEquals("ready", v.go(online = true))
    }

    @Test fun aVersionWhoseCodeDoesNotWorkIsDroppedForGood() {
        site = two; boot().go(); boot()
        site = Build('3', 300, mapOf("src/main.js" to "bad")); boot().go()
        val v = launch()
        v.loading(v.pick()); assertEquals("bad", read(v))
        v.failed(v.running, "test", broken = true); v.loading(v.pick()); assertEquals("two", read(v)); v.booted(v.running)
        assertEquals("failed", v.go(online = true)) // the site still serves it: no loop
        assertEquals("failed", boot().go(online = true))
        site = Build('4', 400, mapOf("src/main.js" to "four")); assertEquals("ready", v.go()); assertEquals("four", read(boot()))
    }

    private fun start(want: String) = launch().also { it.loading(it.pick()); assertEquals(want, read(it)) }

    @Test fun oneThatWasSlowStepsBackAndIsTriedAgain() {
        site = two; boot().go()
        fun fail() = start("two").also { it.failed(it.running, "slow"); it.loading(it.pick()); assertEquals("one", read(it)); it.booted(it.running) }
        assertEquals("current", fail().go()) // not again while this launch lasts
        var v = fail() // the next launch tries once more
        assertEquals("current", v.go()); assertEquals("one", read(boot()))
        assertEquals("ready", v.go(online = true)) // a player who asks gets it at once
        v.loading(v.pick()); assertEquals("two", read(v)); v.failed(v.running, "slow")
        fail()
        time += 23 * 3_600_000L; assertEquals("current", boot().go())
        time += 2 * 3_600_000L; assertEquals("ready", boot().go())
        // ended twice before the title, by whatever: the same
        start("two"); start("two"); v = start("one")
        assertEquals("current", v.go()); assertEquals("ready", v.go(online = true))
        repeat(5) { start("two").left() } // but leaving while it loads is not a try
    }

    @Test fun oneThatHasStartedBeforeIsNotGivenUpOnAfterOneBadStart() {
        site = two; boot().go(); boot()
        repeat(3) {
            val v = start("two"); v.failed(v.running, "test", broken = true); v.loading(v.pick()); assertEquals("one", read(v))
            assertEquals("current", v.go()); assertEquals("two", read(boot()))
        }
        repeat(2) { start("two").let { it.failed(it.running, "test", broken = true) } }
        val v = boot(); assertEquals("one", read(v)) // twice in a row: not for a day, unless asked for
        assertEquals("current", v.go()); assertEquals("ready", v.go(online = true)); assertEquals("two", read(boot()))
    }

    @Test fun aFileThatWentBadIsFoundAndFetchedAgain() {
        site = two; boot().go(); boot()
        val f = File(game, "f/" + GameVersions.sha256("two".toByteArray())); f.writeText("xxx")
        site = Build('3', 300, mapOf("src/main.js" to "two", "src/new.js" to "newer")); assertEquals("ready", boot().go())
        val v = start("xxx"); v.failed(v.running, "test", broken = true); assertFalse(f.exists())
        v.loading(v.pick()); assertEquals("one", read(v)); v.booted(v.running) // the version before it used the same file
        asked.clear()
        assertEquals("ready", v.go()); assertEquals(listOf("src/main.js"), asked.filter { it.startsWith("src/") })
        assertEquals('3', boot().running.sha.first()); assertEquals("two", read(boot()))
    }

    @Test fun theAppsOwnNewerCopyWinsAndARollbackIsFollowed() {
        site = two; boot().go(); boot()
        app = Build('6', 150, mapOf("src/main.js" to "app 1.1")); assertEquals("two", read(boot()))
        app = Build('7', 250, mapOf("src/main.js" to "app 1.2"))
        val v = boot(); assertEquals("app 1.2", read(v))
        assertEquals("current", v.go()) // newer than the site: quietly it stays,
        assertEquals("ready", v.go(online = true)) // but Online takes what the site serves
        assertEquals("two", read(boot())); assertEquals("two", read(boot()))
        app = Build('8', 260, mapOf("src/main.js" to "app 1.3")); assertEquals("app 1.3", read(boot()))
        site = Build('9', 900, mapOf("src/main.js" to "nine")); boot().go(); assertEquals("nine", read(boot()))
        site = Build('a', 800, mapOf("src/main.js" to "eight")); assertEquals("ready", boot().go()); assertEquals("eight", read(boot()))
    }

    @Test fun aChangedPictureMayFollowLater() {
        site = two
        assertEquals("ready", boot().go(online = true)); assertFalse("assets/a.webp" in asked)
        val v = boot(); assertEquals("two", read(v)); assertEquals("pic", read(v, "assets/a.webp"))
        assertEquals("current", v.go()); assertEquals("PIC", read(boot(), "assets/a.webp"))
    }

    @Test fun filesCutShortOnTheDeviceAreNotUsed() {
        site = two; boot().go(); boot()
        File(game, "f/" + GameVersions.sha256("two".toByteArray())).writeText("t"); assertEquals("one", read(boot()))
        assertEquals("ready", boot().go()); assertEquals("two", read(boot()))
        File(game, "state.json").writeText("{\"v\":1,\"nex"); assertEquals("one", read(boot()))
    }

    @Test fun whatOnlyANewAppCanDoAndAnAppThatMayNotUpdateItself() {
        site = Build('2', 200, contract = 2); assertEquals("store", boot().go(online = true))
        site = two; boot().go(); assertEquals("two", read(boot()))
        val off = launch(enabled = false)
        assertEquals("one", read(off)); assertFalse(game.exists()); assertEquals("store", off.go(online = true))
    }

    @Test fun onlyASafeListIsAccepted() {
        val file = JSONArray(listOf(GameVersions.sha256(ByteArray(0)), 1))
        fun with(change: (JSONObject) -> Unit) = GameManifest.read(JSONObject(two.bundle).also(change).toString())
        assertNotNull(with {})
        for (path in listOf("../x", "a/../x", "/etc/passwd", "a//b", ".hidden", "a/.git/x", "C:\\x", "a\\b", "a b", "a/", "", "a\n", "é.js", "x".repeat(201)))
            assertNull(path, with { it.getJSONObject("files").put(path, file) })
        assertNull(with { it.put("v", 2) }); assertNull(with { it.put("sha", "x") }); assertNull(with { it.put("race", "") }); assertNull(with { it.put("files", JSONObject()) })
        assertNull(with { it.getJSONObject("files").put("index.html", JSONArray(listOf(GameVersions.sha256(ByteArray(0)), 21 shl 20))) })
        assertNull(GameManifest.read("<html>")); assertNull(GameManifest.read(null))
    }
}
