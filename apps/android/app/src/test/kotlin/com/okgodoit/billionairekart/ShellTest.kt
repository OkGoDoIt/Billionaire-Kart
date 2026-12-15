package com.okgodoit.billionairekart

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The load controller always lands somewhere playable and never loops (architecture 5.2). */
class ShellTest {
    private val live = "http://localhost:5210"
    private val bundled = Origins.BUNDLED + "/"

    private class Fake : Shell.Effects {
        var t = 0L
        var net = true
        val loads = mutableListOf<String>()
        val probes = mutableListOf<(Boolean) -> Unit>()
        val timers = mutableListOf<Triple<Long, () -> Unit, BooleanArray>>()
        var stopped = 0
        val available = mutableListOf<Boolean>()
        override fun now() = t
        override fun networkUp() = net
        override fun probe(done: (Boolean) -> Unit) { probes += done }
        override fun load(url: String) { loads += url }
        override fun stopLoading() { stopped++ }
        override fun after(ms: Long, fn: () -> Unit): () -> Unit {
            val cancelled = BooleanArray(1)
            timers += Triple(t + ms, fn, cancelled)
            return { cancelled[0] = true }
        }
        override fun liveAvailableChanged(available: Boolean) { this.available += available }
        val stoppedScreen = mutableListOf<Boolean>()
        override fun stopped(on: Boolean) { stoppedScreen += on }
        override fun log(message: String) {}
        fun advance(ms: Long) {
            val end = t + ms
            while (true) {
                val due = timers.filter { !it.third[0] && it.first <= end }.minByOrNull { it.first } ?: break
                timers.remove(due); t = due.first; due.second()
            }
            t = end
        }
        fun answer(ok: Boolean) = probes.removeAt(0)(ok)
    }

    private fun shell(f: Fake, force: Boolean = false, startPath: String = "", checkNetwork: Boolean = true) =
        Shell(live, force, startPath, checkNetwork, f)

    @Test fun reachableLiveThatReportsReadyStaysLive() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(true)
        assertEquals(listOf("$live/"), f.loads)
        s.onCommit(live); f.advance(1000)
        s.onMessage("app.boot", live); f.advance(30_000) // a slow boot is fine while nothing fails
        s.onMessage("app.ready", live)
        f.advance(120_000)
        assertEquals(Shell.Phase.LIVE, s.phase)
        assertEquals(listOf("$live/"), f.loads)
    }

    @Test fun deadPortFallsBackOnceWithoutLoading() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(false)
        assertEquals(listOf(bundled), f.loads)
        assertEquals(Shell.Phase.BUNDLED, s.phase)
        f.advance(600_000)
        assertEquals(listOf(bundled), f.loads) // final: no retry loop
    }

    @Test fun noNetworkGoesStraightToTheBundle() {
        val f = Fake().apply { net = false }; val s = shell(f)
        s.start()
        assertTrue(f.probes.isEmpty())
        assertEquals(listOf(bundled), f.loads)
    }

    @Test fun eachWatchdogFallsBack() {
        // no commit within 8 s
        Fake().let { f -> val s = shell(f); s.start(); f.answer(true); f.advance(8_001)
            assertEquals(listOf("$live/", bundled), f.loads); assertEquals(1, f.stopped) }
        // committed but no app.boot within 5 s (a captive portal or the wrong page)
        Fake().let { f -> val s = shell(f); s.start(); f.answer(true); f.advance(2_000); s.onCommit(live); f.advance(5_001)
            assertEquals(listOf("$live/", bundled), f.loads) }
        // the page's own loader gave up before app.ready
        Fake().let { f -> val s = shell(f); s.start(); f.answer(true); s.onCommit(live); s.onMessage("app.boot", live)
            s.onMessage("app.bootFailed", live); assertEquals(listOf("$live/", bundled), f.loads) }
        // main-frame error
        Fake().let { f -> val s = shell(f); s.start(); f.answer(true); s.onMainFrameError(live, "-6 refused")
            assertEquals(listOf("$live/", bundled), f.loads) }
    }

    @Test fun bundledPageMessagesDoNotCountAsLive() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(true); s.onCommit(live)
        s.onMessage("app.boot", Origins.BUNDLED)
        f.advance(5_001)
        assertEquals(Shell.Phase.BUNDLED, s.phase)
        s.onMessage("app.ready", Origins.BUNDLED); s.onMessage("app.bootFailed", Origins.BUNDLED)
        s.onMainFrameError(Origins.BUNDLED, "x"); f.advance(60_000)
        assertEquals(listOf("$live/", bundled), f.loads)
    }

    @Test fun afterReadyNothingSwapsTheLivePage() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(true); s.onCommit(live); s.onMessage("app.boot", live); s.onMessage("app.ready", live)
        s.onMessage("app.bootFailed", live); s.onMainFrameError(live, "late"); s.onNetwork(true); s.onForeground(120_000)
        assertEquals(listOf("$live/"), f.loads)
    }

    @Test fun backToLiveOnlyWhenThePageAsks() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(false)
        s.lastScreen = "race"
        s.onForeground(120_000)
        assertTrue("never probes mid-race", f.probes.isEmpty())
        s.lastScreen = "title"
        s.onForeground(30_000)
        assertTrue("short trips away do not probe", f.probes.isEmpty())
        s.onForeground(61_000); f.answer(false)
        assertEquals(emptyList<Boolean>(), f.available)
        s.onForeground(61_000)
        assertTrue("backs off after a failed probe", f.probes.isEmpty())
        f.advance(61_000); s.onForeground(61_000); f.answer(true)
        assertEquals(listOf(true), f.available)
        assertEquals(listOf(bundled), f.loads) // nothing reloads by itself
        s.goLive("online"); f.answer(true)
        assertEquals(listOf(bundled, "$live/?go=online"), f.loads)
        f.advance(8_001) // the live load stalls: back to the bundle, once
        assertEquals(listOf(bundled, "$live/?go=online", bundled), f.loads)
        assertFalse("the bundled page must not offer Online straight back", s.liveAvailable)
    }

    @Test fun aLiveDeployThatAnswersTheProbeButFailsIsNotOfferedAgainAtOnce() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(false); s.lastScreen = "main"
        s.onNetwork(true); f.answer(true)
        assertTrue(s.liveAvailable)
        // version.txt answers, the page never sends app.boot (a bad deploy)
        s.goLive("online"); f.answer(true); s.onCommit(live); f.advance(5_001)
        assertEquals(Shell.Phase.BUNDLED, s.phase)
        assertFalse(s.liveAvailable)
        s.onForeground(61_000)
        assertTrue("no re-probe inside the first backoff step", f.probes.isEmpty())
        f.advance(59_000)
        assertTrue("nothing before the minute is up", f.probes.isEmpty())
        f.advance(1_000) // amendment 3: the app checks again by itself, no foreground or network event
        assertEquals(1, f.probes.size); f.answer(true)
        assertTrue("offered again after 1 min", s.liveAvailable)
        // it fails the same way again: the next check is 5 min later
        s.goLive("title"); f.answer(true); s.onCommit(live); s.onMessage("app.boot", live); s.onMessage("app.bootFailed", live)
        assertFalse(s.liveAvailable)
        f.advance(120_000); s.onForeground(61_000)
        assertTrue("still backing off at 2 min", f.probes.isEmpty())
        f.advance(180_000)
        assertEquals("checked at 5 min", 1, f.probes.size); f.answer(true)
        assertTrue(s.liveAvailable)
        // a live load that reaches app.ready clears the record
        s.goLive("title"); f.answer(true); s.onCommit(live); s.onMessage("app.boot", live); s.onMessage("app.ready", live)
        assertEquals(Shell.Phase.LIVE, s.phase)
        assertEquals(listOf(bundled, "$live/?go=online", bundled, "$live/", bundled, "$live/"), f.loads)
        f.advance(3_600_000)
        assertTrue("no timed checks once live", f.probes.isEmpty())
    }

    @Test fun timedLiveChecksRunOnlyOnTheMenuAndStopAfterThree() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(true); s.onCommit(live); f.advance(Shell.BOOT_MS) // a live page that never booted
        assertEquals(Shell.Phase.BUNDLED, s.phase)
        s.lastScreen = "race"
        f.advance(60_000)
        assertTrue("never mid-race", f.probes.isEmpty())
        s.lastScreen = "results"
        assertTrue(f.probes.isEmpty())
        s.lastScreen = "main" // the check that fell due mid-race runs on the way back to the menu
        assertEquals(1, f.probes.size); f.answer(false)
        assertFalse(s.liveAvailable)
        f.advance(299_000); assertTrue(f.probes.isEmpty())
        f.advance(1_000); assertEquals("second check at 5 min", 1, f.probes.size); f.answer(false)
        f.advance(899_000); assertTrue(f.probes.isEmpty())
        f.advance(1_000); assertEquals("third check at 15 min", 1, f.probes.size); f.answer(false)
        f.advance(3_600_000)
        assertTrue("no fourth timed check", f.probes.isEmpty())
        s.lastScreen = "title"; assertTrue(f.probes.isEmpty())
        assertEquals(listOf("$live/", bundled), f.loads) // nothing reloads by itself
    }

    // ---- the network came back: one live check with no wait, at most every 10 s ----

    @Test fun theNetworkComingBackSkipsTheWaitOnce() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(false); s.lastScreen = "main"
        s.onForeground(61_000); f.answer(false) // now a minute's wait
        s.onNetwork(false); f.advance(1_000)
        assertTrue(f.probes.isEmpty())
        s.onNetwork(true)
        assertEquals("checked at once", 1, f.probes.size); f.answer(false)
        s.lastScreen = "title"; s.lastScreen = "main"; s.onForeground(61_000); f.advance(50_000)
        assertTrue("once: the next one waits again", f.probes.isEmpty())
        // after a live load that failed (a wait of its own)
        f.advance(400_000); s.onForeground(61_000); f.answer(true)
        s.goLive("online"); f.answer(true); s.onCommit(live); f.advance(5_001); s.lastScreen = "main"
        assertEquals(Shell.Phase.BUNDLED, s.phase)
        s.onNetwork(false); s.onNetwork(true)
        assertEquals(1, f.probes.size); f.answer(true)
        assertTrue(s.liveAvailable)
        assertEquals(listOf(bundled, "$live/?go=online", bundled), f.loads) // nothing reloads by itself
    }

    @Test fun aNetworkThatComesAndGoesIsCheckedAtMostEveryTenSeconds() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(false); s.lastScreen = "main"
        s.onNetwork(false); s.onNetwork(true)
        assertEquals(1, f.probes.size)
        f.advance(1_000); s.onNetwork(false); s.onNetwork(true); f.answer(false) // it went while the check ran
        repeat(5) { f.advance(1_000); s.onNetwork(false); s.onNetwork(true) }
        f.advance(3_999)
        assertTrue("not inside 10 s", f.probes.isEmpty())
        f.advance(1)
        assertEquals("one for all of them", 1, f.probes.size); f.answer(false)
        f.advance(2_000); s.onNetwork(true); s.onNetwork(false); f.advance(30_000)
        assertTrue("gone again before its turn: none", f.probes.isEmpty())
    }

    @Test fun theNetworkCheckWaitsForTheMenu() {
        val f = Fake().apply { net = false }; val s = shell(f)
        s.start() // no network: the bundled copy
        f.net = true; s.onNetwork(true)
        assertTrue("the page has not said where it is", f.probes.isEmpty())
        s.lastScreen = "race"; f.advance(60_000)
        assertTrue("never mid-race", f.probes.isEmpty())
        s.lastScreen = "main"
        assertEquals(1, f.probes.size); f.answer(true)
        assertEquals(listOf(true), f.available)
        assertEquals(listOf(bundled), f.loads)
        // never while the live game runs, nor kept for after it
        val g = Fake(); val l = shell(g)
        l.start(); g.answer(true); l.onCommit(live); l.onMessage("app.boot", live); l.onMessage("app.ready", live)
        l.lastScreen = "main"; l.onNetwork(false); l.onNetwork(true)
        assertTrue(g.probes.isEmpty())
    }

    /** "Can't reach the online server" asks the player to try again: the network coming back is noticed there, and a link
     *  opened again there may be checked. Online (the page's own request) still needs the menu. */
    @Test fun theUnreachableScreenCountsForChecksAndLinksButNotForGoLive() {
        val f = Fake().apply { net = false }; val s = shell(f)
        s.start(); s.lastScreen = "linkUnreachable"
        assertTrue(s.mayCheck()); assertFalse(s.mayGoLive(Origins.BUNDLED))
        f.net = true; s.onNetwork(true)
        assertEquals(1, f.probes.size); f.answer(true)
        assertEquals(listOf(true), f.available)
        assertEquals("nothing loads by itself", listOf(bundled), f.loads)
        s.lastScreen = "race"; assertFalse(s.mayCheck())
    }

    @Test fun startPathAndForcedBundle() {
        Fake().let { f -> val s = shell(f, startPath = "/apps/shared/probe.html"); s.start(); f.advance(60_000)
            assertEquals(listOf("$live/apps/shared/probe.html"), f.loads); assertEquals(Shell.Phase.UNWATCHED, s.phase) }
        Fake().let { f -> val s = shell(f, force = true); s.start(); assertTrue(f.probes.isEmpty())
            assertEquals(listOf(bundled), f.loads) }
        Fake().let { f -> val s = shell(f, force = true, startPath = "/__debug/bridge.html"); s.start()
            assertEquals(listOf(Origins.BUNDLED + "/__debug/bridge.html"), f.loads) }
    }

    @Test fun crashRestartBeginsAgain() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(true); s.onCommit(live); s.onMessage("app.boot", live); s.onMessage("app.ready", live)
        s.start() // renderer gone
        assertEquals(1, f.probes.size)
        f.answer(true)
        assertEquals(listOf("$live/", "$live/"), f.loads)
        assertEquals(Shell.Phase.LIVE_LOADING, s.phase)
    }

    @Test fun crashRecoveryHasAnEnd() {
        // amendment 4: three restarts a minute, then the bundled copy once, then nothing until the foreground
        val f = Fake(); val s = shell(f)
        fun liveReady() { f.answer(true); s.onCommit(live); s.onMessage("app.boot", live); s.onMessage("app.ready", live) }
        s.start(); liveReady()
        repeat(3) { i ->
            f.advance(5_000)
            assertTrue("restart ${i + 1} of 3", s.onRendererGone())
            liveReady()
        }
        assertEquals(List(4) { "$live/" }, f.loads)
        f.advance(5_000)
        assertTrue("the fourth crash inside a minute goes to the bundled copy", s.onRendererGone())
        assertEquals(bundled, f.loads.last())
        assertTrue("no probe for it", f.probes.isEmpty())
        assertFalse(s.liveAvailable)
        f.advance(5_000)
        assertFalse("the bundled copy crashing too stops the reloads", s.onRendererGone())
        assertEquals(Shell.Phase.STOPPED, s.phase)
        assertEquals("the screen with Reload, only now", listOf(true), f.stoppedScreen)
        val stoppedLoads = f.loads.size
        f.advance(600_000); s.lastScreen = "title"; s.onNetwork(true); s.goLive("online")
        assertTrue(f.probes.isEmpty())
        assertEquals(stoppedLoads, f.loads.size)
        s.onForeground(5_000) // even a short trip away: back in front, start again
        assertEquals(listOf(true, false), f.stoppedScreen)
        assertEquals(Shell.Phase.PROBING, s.phase)
        liveReady()
        assertEquals("$live/", f.loads.last())
        f.advance(1_000)
        assertTrue("the count started over", s.onRendererGone())
        assertEquals(Shell.Phase.PROBING, s.phase)
    }

    @Test fun crashesSpreadOverTimeAlwaysRestart() {
        val f = Fake(); val s = shell(f)
        fun liveReady() { f.answer(true); s.onCommit(live); s.onMessage("app.boot", live); s.onMessage("app.ready", live) }
        s.start(); liveReady()
        repeat(10) {
            f.advance(25_000) // never more than three inside any minute
            assertTrue(s.onRendererGone()); liveReady()
        }
        assertEquals(List(11) { "$live/" }, f.loads)
        // a burst ends on the bundled copy, once
        f.advance(61_000)
        repeat(3) { assertTrue(s.onRendererGone()); liveReady() }
        assertTrue(s.onRendererGone()); assertEquals(bundled, f.loads.last())
        // however long the bundled copy then holds, its next crash stops (amendment 4, as iOS CrashLimit)
        f.advance(600_000)
        val loads = f.loads.size
        assertFalse(s.onRendererGone())
        assertEquals(Shell.Phase.STOPPED, s.phase)
        assertEquals(loads, f.loads.size)
        s.onForeground(1_000)
        liveReady()
        assertTrue("back in front: the count and the bundled try start over", s.onRendererGone())
    }

    // ---- amendment 2: a room or Online link on the bundled copy's menu tries the live game first ----

    private fun bundledByProbe(f: Fake): Shell {
        val s = shell(f); s.start(); f.answer(false)
        assertEquals(Shell.Phase.BUNDLED, s.phase)
        f.loads.clear()
        return s
    }

    @Test fun aLinkOnTheBundledMenuLoadsLiveWhenTheSiteAnswers() {
        val f = Fake(); val s = bundledByProbe(f)
        var before = 0; val done = mutableListOf<Boolean>()
        assertTrue(s.liveForLink({ before++ }, { true }) { done += it })
        assertFalse(s.liveForLink({ before++ }, { true }) { done += it }) // one check at a time
        f.answer(true)
        assertEquals(1, before)
        assertEquals(listOf(true), done)
        assertEquals(listOf("$live/"), f.loads)
        assertEquals(Shell.Phase.LIVE_LOADING, s.phase)
    }

    @Test fun aLinkStaysOnTheBundledPageWhenTheSiteIsDown() {
        val f = Fake(); val s = bundledByProbe(f)
        var before = 0; val done = mutableListOf<Boolean>()
        assertTrue(s.liveForLink({ before++ }, { true }) { done += it })
        f.answer(false)
        assertEquals(0, before); assertEquals(listOf(false), done)
        assertTrue(f.loads.isEmpty()); assertEquals(Shell.Phase.BUNDLED, s.phase)
    }

    @Test fun aLinkStaysWhenThePlayerLeftTheMenuMeanwhileButThePageLearnsTheSiteIsUp() {
        val f = Fake(); val s = bundledByProbe(f)
        val done = mutableListOf<Boolean>()
        assertTrue(s.liveForLink({ error("no load") }, { false }) { done += it })
        f.answer(true)
        assertEquals(listOf(false), done); assertTrue(f.loads.isEmpty())
        assertTrue("the check proved the site up", s.liveAvailable)
        assertEquals(listOf(true), f.available)
    }

    @Test fun noLiveCheckForALinkOutsideTheBundledCopy() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(true); s.onCommit(live); s.onMessage("app.boot", live); s.onMessage("app.ready", live)
        assertFalse(s.liveForLink({}, { true }) {}) // live already
        assertTrue(f.probes.isEmpty())
    }

    @Test fun aLinkIsCheckedEvenWhileTheBackoffAfterAFailedLiveLoadRuns() {
        val g = Fake(); val b = shell(g)
        b.start(); g.answer(true); b.onCommit(live); g.advance(Shell.BOOT_MS) // a live page that never booted
        assertEquals(Shell.Phase.BUNDLED, b.phase)
        assertFalse(b.liveAvailable)
        g.loads.clear()
        var before = 0; val done = mutableListOf<Boolean>()
        assertTrue("a link is the player's own act: one check", b.liveForLink({ before++ }, { true }) { done += it })
        g.answer(true)
        assertEquals(1, before); assertEquals(listOf(true), done)
        assertEquals(listOf("$live/"), g.loads)
        // the site still fails the same way: back to the bundle, and Online is not offered straight back
        b.onCommit(live); g.advance(Shell.BOOT_MS)
        assertEquals(Shell.Phase.BUNDLED, b.phase)
        assertFalse(b.liveAvailable)
    }

    // ---- amendment 11: nav.goLive can carry a link ----

    @Test fun goLiveIsAllowedOnlyFromTheBundledMenu() {
        val f = Fake(); val s = bundledByProbe(f)
        assertTrue("before the page says where it is: not yet", !s.mayGoLive(Origins.BUNDLED))
        s.lastScreen = "main"; assertTrue(s.mayGoLive(Origins.BUNDLED))
        s.lastScreen = "title"; assertTrue(s.mayGoLive(Origins.BUNDLED))
        assertFalse("not from a live page", s.mayGoLive(live))
        assertFalse(s.mayGoLive(null))
        for (screen in listOf("race", "results", "pause", "onlineHub", "racerSelect")) {
            s.lastScreen = screen; assertFalse(screen, s.mayGoLive(Origins.BUNDLED))
        }
        // and never once the live copy is showing
        val g = Fake(); val l = shell(g)
        l.start(); g.answer(true); l.onCommit(live); l.onMessage("app.boot", live); l.onMessage("app.ready", live)
        l.lastScreen = "main"
        assertFalse(l.mayGoLive(Origins.BUNDLED))
    }

    @Test fun goLiveWithALinkLoadsLiveWithItAsLaunchUrl() {
        val f = Fake(); val s = bundledByProbe(f); s.lastScreen = "main"
        var launch: String? = null
        s.goLive("online") { launch = "$live/?room=BCDF" }
        assertNull("nothing before the live origin answers", launch)
        f.answer(true)
        assertEquals("$live/?room=BCDF", launch)
        assertEquals(listOf("$live/"), f.loads) // the page routes the link after its title, as at a cold start
        assertEquals(Shell.Phase.LIVE_LOADING, s.phase)
    }

    @Test fun aRaceStartedDuringTheLiveCheckIsNeverLostToIt() {
        for (screen in listOf("race", "racerSelect", "results")) {
            val f = Fake(); val s = bundledByProbe(f); s.lastScreen = "main"
            var launch: String? = null
            s.goLive("online") { launch = "$live/?room=BCDF" }
            f.advance(2_000)
            s.lastScreen = screen // the player went on while the check ran
            f.answer(true)
            assertTrue(screen, f.loads.isEmpty())
            assertNull(launch)
            assertEquals(Shell.Phase.BUNDLED, s.phase)
            assertEquals("the page still learns the site is up", listOf(true), f.available)
            s.goLive("online") // and without a link
            f.answer(true)
            assertTrue(screen, f.loads.isEmpty())
            s.lastScreen = "main" // back on the menu nothing loads by itself; asking again does
            assertTrue(f.loads.isEmpty())
            s.goLive("online"); f.answer(true)
            assertEquals(listOf("$live/?go=online"), f.loads)
        }
    }

    @Test fun goLiveWithALinkWhenTheSiteIsDownTellsThePage() {
        val f = Fake(); val s = shell(f)
        s.start(); f.answer(false); s.lastScreen = "main"
        s.onNetwork(true); f.answer(true)
        assertEquals(listOf(true), f.available)
        f.loads.clear()
        var launch: String? = null
        s.goLive("title") { launch = "x" }
        f.answer(false)
        assertNull(launch)
        assertTrue(f.loads.isEmpty())
        assertEquals(listOf(true, false), f.available)
        assertEquals(Shell.Phase.BUNDLED, s.phase)
    }

    @Test fun reloadOnTheStoppedScreenStartsAgain() {
        val f = Fake(); val s = shell(f)
        fun liveReady() { f.answer(true); s.onCommit(live); s.onMessage("app.boot", live); s.onMessage("app.ready", live) }
        s.start(); liveReady()
        repeat(3) { s.onRendererGone(); liveReady() }
        s.onRendererGone() // the bundled copy
        assertFalse(s.onRendererGone())
        assertEquals(Shell.Phase.STOPPED, s.phase)
        assertTrue(s.restartAfterStop("Reload"))
        assertEquals(listOf(true, false), f.stoppedScreen)
        assertEquals(Shell.Phase.PROBING, s.phase)
        liveReady()
        assertFalse("only from a stop", s.restartAfterStop("Reload"))
        assertTrue("the count started over", s.onRendererGone())
    }
}
