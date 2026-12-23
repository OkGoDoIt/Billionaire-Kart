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
    private class Build(c: Char, at: Int, changed: Map<String, String> = emptyMap(), contract: Int = 1, race: String = "aaaaaaaa", edition: String? = null) {
        val sha = c.toString().repeat(40)
        val files = mapOf("index.html" to "<html>", "src/main.js" to "one", "assets/a.webp" to "pic") + changed
        val bundle: String = JSONObject().put("v", 1).put("sha", sha).put("at", at).put("contract", contract).put("race", race).put("edition", edition)
            .put("files", JSONObject(files.mapValues { JSONArray(listOf(GameVersions.sha256(it.value.toByteArray()), it.value.length)) })).toString()
    }

    private val home: File = File.createTempFile("bk-versions", "").also { it.delete(); it.mkdirs() }
    private val game = File(home, "game")
    private var app = Build('1', 100)
    private val two = Build('2', 200, mapOf("src/main.js" to "two", "src/new.js" to "new", "assets/a.webp" to "PIC"), race = "bbbbbbbb")
    @Volatile private var site: Build? = null
    /** Versions kept for store builds, by race version. */
    private val keeps = mutableMapOf<String, Build>()
    @Volatile private var alter: ((String, String?) -> String?)? = null
    private val asked = LinkedBlockingQueue<String>()

    private var time = 1_000_000_000_000L

    @After fun tidy() { home.deleteRecursively() }

    private fun launch(enabled: Boolean = true) = GameVersions(app.bundle, game, "https://site", enabled, { it() }, {}, { time }).also { v ->
        v.fetch = { name, max, stopped ->
            val path = name.substringBefore('?')
            asked += path
            if (stopped()) throw IOException("stopped")
            val folder = Regex("^v/(\\w+)/").find(path)
            val name = path.substring(folder?.value?.length ?: 0)
            val from = if (folder == null) site else if (site == null) null else keeps[folder.groupValues[1]]
            val plain = from?.let { if (path == "version.txt") it.sha + "\n" else if (name == "bundle.json") it.bundle else it.files[name] }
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
    private fun GameVersions.go(online: Boolean = false, kept: String? = null): String {
        val answer = LinkedBlockingQueue<String>()
        update(online, kept, { _, _ -> }) { answer += it }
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
        v.update(false, progress = { _, _ -> }) { quiet += it }
        Thread.sleep(100)
        assertTrue(v.stop())
        held.countDown()
        assertEquals("failed", quiet.poll(20, TimeUnit.SECONDS))
        assertEquals(null, v.checked) // stopped, so it came to nothing: device.info does not call it failed
        assertEquals("one", read(boot()))
        assertEquals("ready", v.go(online = true))
        assertEquals(null, v.checked) // nor does it tell of the player's own
        v.go(); assertEquals("ready", v.checked?.first)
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

    @Test fun aVersionTheSiteHasTakenBackIsDroppedBeforeALaunchCanStartIt() {
        val three = Build('3', 300, mapOf("src/main.js" to "three")); val four = Build('4', 400, mapOf("src/main.js" to "four"))
        // back to the copy the app came with, to one from before it, and to a download that is running
        site = two; var v = boot(); assertEquals("ready", v.go())
        site = app; asked.clear(); assertEquals("current", v.go()); assertEquals(listOf("version.txt"), asked.toList()); assertEquals("one", read(boot()))
        site = two; v.go(); site = Build('9', 50, mapOf("src/main.js" to "old")); assertEquals("current", v.go()); assertEquals("one", read(boot()))
        site = two; v.go(); v = boot(); site = three; assertEquals("ready", v.go())
        site = two; assertEquals("current", v.go(online = true)); assertEquals("two", read(boot()))
        // back to one in between, which cannot be fetched just now: the one that was taken back does not start meanwhile
        game.deleteRecursively(); site = four; v = boot(); v.go()
        site = three; alter = { p, b -> if (p == "src/main.js") null else b }; assertEquals("failed", v.go()); assertEquals("one", read(boot()))
        // back to one that does not work here
        alter = null; v.go(); v = start("three"); v.failed(v.running, "test", broken = true); v.loading(v.pick()); v.booted(v.running)
        site = four; assertEquals("ready", v.go()); site = three; assertEquals("failed", v.go()); assertEquals("one", read(boot()))
        // and while a kept version runs: the way back leads to what the site serves
        game.deleteRecursively(); v = current(); v.goKept(); v.use()
        site = three; assertEquals("ready", v.go()); site = two; assertEquals("current", v.go()); assertEquals(two.sha, v.pick().sha); v.use(); assertEquals("two", read(v))
    }

    @Test fun aStepOnTheWayToTheNewestStillStarts() {
        site = two; val v = boot(); v.go()
        site = Build('3', 300, mapOf("src/main.js" to "three")); alter = { p, b -> if (p == "src/main.js") null else b }
        assertEquals("failed", v.go()); assertEquals("two", read(boot()))
    }

    @Test fun oneThatStartsAndThenKeepsCrashingIsPutAside() {
        site = two; boot().go()
        fun crash() = boot().also { assertEquals("two", read(it)); it.keptCrashing(it.running); it.loading(it.shipped); it.booted(it.running) }
        var v = crash(); assertEquals("current", v.go()) // the site still serves it
        assertEquals("one", read(boot())); assertEquals("current", boot().go())
        assertEquals("ready", v.go(online = true)); v = crash() // a player who asks gets it at once
        time += 25 * 3_600_000L; assertEquals("ready", boot().go()); v = crash()
        site = Build('3', 300, mapOf("src/main.js" to "three")); assertEquals("ready", v.go()); assertEquals("three", read(boot())) // a newer one at once
        // the copy the app came with is never put aside; a damaged file is fetched again and nothing is held against the version
        game.deleteRecursively(); site = two; v = boot(); v.keptCrashing(v.running); assertEquals("ready", v.go())
        v = boot(); File(game, "f/" + GameVersions.sha256("two".toByteArray())).writeText("tw0"); v.keptCrashing(v.running); v.loading(v.shipped); v.booted(v.running)
        assertEquals("ready", v.go()); assertEquals("two", read(boot()))
    }

    @Test fun aDeployBetweenTheTwoAnswersBringsInNothing() {
        site = two; alter = { p, b -> if (p == "version.txt") "4".repeat(40) + "\n" else b }
        assertEquals("failed", boot().go(online = true)); assertEquals(listOf("version.txt", "bundle.json"), asked.toList()); assertEquals("one", read(boot()))
    }

    @Test fun anAppNeverTakesAnotherEdition() {
        val changed = mapOf("src/main.js" to "two")
        for ((own, other) in listOf("store" to null, null to "store")) {
            game.deleteRecursively(); app = Build('1', 100, edition = own)
            site = Build('2', 200, changed, edition = other); keeps["cccccccc"] = Build('5', 150, changed, race = "cccccccc", edition = other)
            asked.clear()
            for (answer in listOf(boot().go(), boot().go(online = true), boot().goKept())) assertEquals("failed", answer)
            assertEquals("one", read(boot())); assertFalse(asked.any { it.endsWith("main.js") })
            site = Build('3', 300, changed, edition = own); assertEquals("ready", boot().go()); assertEquals("two", read(boot()))
            app = Build('1', 100, edition = other); assertEquals("one", read(boot())) // the app was replaced by the other one, over the same folder
        }
        assertNull(GameManifest.read(JSONObject(two.bundle).put("edition", 7).toString()))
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

    // ---- versions kept for store builds: KEPT is what a store player has, two what the site serves ----

    private val store = Build('5', 150, mapOf("src/main.js" to "kept", "src/old.js" to "old", "assets/b.webp" to "b"), race = "cccccccc")
    private fun GameVersions.goKept(race: String = "cccccccc") = go(online = true, kept = race)
    /** What update.use does, to the title. */
    private fun GameVersions.use() = wanted().let { loading(it); booted(it) }
    /** A device that is up to date, and a site that keeps [store]. */
    private fun current(): GameVersions { site = two; keeps["cccccccc"] = store; boot().go(); return boot().also { asked.clear() } }

    @Test fun aKeptVersionIsNeverWhatALaunchPicksAndTheWayBackNeedsNothing() {
        val v = current()
        assertEquals("ready", v.goKept())
        assertEquals(listOf("v/cccccccc/assets/b.webp", "v/cccccccc/bundle.json", "v/cccccccc/src/main.js", "v/cccccccc/src/old.js"), asked.sorted())
        assertEquals("two", read(v)); assertNull(v.visiting); assertEquals("two", read(boot()))
        v.use()
        assertEquals(listOf("kept", "old", null), listOf("src/main.js", "src/old.js", "src/new.js").map { read(v, it) })
        assertEquals(store.sha, v.visiting?.sha); assertEquals("two", read(boot()))
        v.loading(v.running); assertEquals(store.sha, v.visiting?.sha); assertEquals(two.sha, v.pick().sha) // waking up is not a change
        asked.clear()
        assertEquals("ready", v.go(online = true)); assertEquals(listOf("version.txt"), asked.toList())
        v.use(); assertEquals("two", read(v)); assertNull(v.visiting)
        site = null // the next time it is here already, also after a restart of the app
        for (x in listOf(v, boot())) { assertEquals("ready", x.goKept()); x.use(); assertEquals("kept", read(x)); x.use(); assertEquals("two", read(x)) }
    }

    @Test fun aKeptVersionTheAppCameWithIsNotFetched() {
        val v = current()
        assertEquals("current", v.goKept("bbbbbbbb")); assertEquals("ready", v.goKept("aaaaaaaa")); assertTrue(asked.isEmpty())
        v.use(); assertEquals("one", read(v)); assertEquals(app.sha, v.visiting?.sha); v.use(); assertEquals("two", read(v)); assertNull(v.visiting)
        game.deleteRecursively(); val w = boot(); w.go() // an update that has not loaded yet is an update, not a visit
        assertEquals("ready", w.goKept("bbbbbbbb")); w.use(); assertEquals("two", read(w)); assertNull(w.visiting)
    }

    @Test fun aDeployWhileOnAKeptVersion() {
        val v = current()
        v.goKept(); v.use(); asked.clear()
        assertEquals("current", v.go()); assertEquals(listOf("version.txt"), asked.toList())
        site = Build('4', 400, mapOf("src/main.js" to "four"), race = "dddddddd")
        assertEquals("ready", v.go()); assertEquals("kept", read(v)); assertEquals("old", read(v, "src/old.js"))
        assertEquals("ready", v.go(online = true)); v.use(); assertEquals("four", read(v))
        asked.clear(); assertEquals("ready", v.goKept()); assertTrue(asked.isEmpty()); v.use()
        site = Build('6', 500, mapOf("src/main.js" to "six"), race = "eeeeeeee"); assertEquals("ready", v.go(online = true)); v.use(); assertEquals("six", read(v))
    }

    @Test fun fromOneKeptVersionStraightToAnother() {
        val v = current()
        keeps["ffffffff"] = Build('8', 120, mapOf("src/main.js" to "other"), race = "ffffffff")
        v.goKept(); v.use(); assertEquals("ready", v.goKept("ffffffff")); assertEquals("kept", read(v))
        v.use(); assertEquals("other", read(v)); v.use(); assertEquals("two", read(v))
        site = Build('4', 400, mapOf("src/main.js" to "four")); v.go() // (a download tidies up)
        assertFalse(File(game, store.sha + ".json").exists()); assertTrue(File(game, "8".repeat(40) + ".json").exists())
    }

    @Test fun aKeptVersionThatCannotBeHadChangesNothing() {
        val v = current()
        val troubles = mapOf<String, (String, String?) -> String?>("gone" to { _, _ -> null }, "sign-in page" to { _, _ -> "<html>" },
            "another version" to { p, b -> if (p.endsWith("bundle.json")) two.bundle else b }, "missing" to { p, b -> if (p.endsWith("old.js")) null else b })
        for ((what, trouble) in troubles) { alter = trouble; assertEquals(what, "failed", v.goKept()); assertEquals(what, two.sha, v.wanted().sha) }
        alter = null
        assertEquals("ready", v.goKept()); site = Build('4', 400, mapOf("src/main.js" to "four")); assertEquals("ready", v.go(online = true)); assertEquals('4', v.wanted().sha.first())
        game.deleteRecursively(); keeps["cccccccc"] = Build('5', 150, contract = 2, race = "cccccccc"); assertEquals("store", boot().goKept())
        assertEquals("store", launch(enabled = false).goKept())
    }

    @Test fun aKeptVersionThatDoesNotStartGivesWayToTheUsualOne() {
        for (broken in listOf(true, false)) {
            game.deleteRecursively()
            val v = current()
            v.goKept(); v.loading(v.wanted()); assertEquals("kept", read(v))
            v.failed(v.running, "test", broken); v.loading(v.pick()); v.booted(v.running)
            assertEquals("two", read(v)); assertNull(v.visiting)
            assertEquals(if (broken) "failed" else "ready", v.goKept()); assertEquals("two", read(boot()))
            if (broken) continue
            v.use(); v.failed(v.running, "test", broken = true); v.use(); assertEquals("ready", v.goKept()) // it has started before
            File(game, "f/" + GameVersions.sha256("kept".toByteArray())).writeText("kepX")
            v.loading(v.wanted()); v.failed(v.running, "test", broken = true); v.use(); asked.clear()
            assertEquals("ready", v.goKept()); assertEquals(listOf("v/cccccccc/bundle.json", "v/cccccccc/src/main.js"), asked.toList())
        }
    }

    @Test fun whatUpdateGetMayName() {
        fun of(race: Any?, at: Any?) = GameVersions.keptRace(JSONObject().apply { if (race != null) put("race", race); if (at != null) put("at", at) })
        assertEquals("", of(null, null)); assertEquals("0123456789abcd", of("0123456789abcd", "/v/0123456789abcd/"))
        for ((race, at) in listOf("0123456789abcd" to null, null to "/v/0123456789abcd/", "0123456789abcd" to "/v/aaaaaaaaaaaaaa/", "0123456789abcd" to "https://evil/v/0123456789abcd/",
            "../../etc" to "/v/../../etc/", "0123456789abcd\n" to "/v/0123456789abcd\n/", 7 to "/v/7/", JSONObject.NULL to JSONObject.NULL)) assertNull("$race $at", of(race, at))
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
