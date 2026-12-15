package com.okgodoit.billionairekart

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every inbound link form becomes one URL on the live origin, or nothing (3.6.3, 5.6). */
class LinksTest {
    private val rel = Origins.RELEASE_LIVE
    private val dev = "http://localhost:5210"

    private fun t(raw: String?, live: String = rel) = Links.translate(raw, live)

    @Test fun appLinksKeepPathQueryAndFragment() {
        assertEquals(Links.Link("$rel/?room=BCDF", "applink"), t("$rel/?room=BCDF"))
        assertEquals(Links.Link("$rel/s/abcDEF1234", "applink"), t("$rel/s/abcDEF1234"))
        assertEquals(Links.Link("$rel/t/silicon-valley/", "applink"), t("$rel/t/silicon-valley/"))
        assertEquals("$rel/?c=abcdefghij#x", t("$rel/?c=abcdefghij#x")?.url)
        assertEquals("$rel/", t(rel)?.url) // no path at all is the root
        assertEquals("$rel/?room=BCDF", t("HTTPS://Billionaire-Kart.OkGoDoIt.com/?room=BCDF")?.url)
    }

    @Test fun aDebugBuildMapsAppLinksToItsLocalServer() {
        assertEquals("$dev/?room=BCDF", t("$rel/?room=BCDF", dev)?.url)
        assertEquals("$dev/t/silicon-valley/", t("bkart://open/t/silicon-valley/", dev)?.url)
    }

    @Test fun schemeLinksBecomeLiveUrls() {
        assertEquals(Links.Link("$rel/?room=BCDF", "scheme"), t("bkart://open/?room=BCDF"))
        assertEquals("$rel/?room=BCDF", t("bkart://open?room=BCDF")?.url)
        assertEquals("$rel/", t("bkart://open")?.url)
        assertEquals("$rel/#moved=abc123", t("bkart://open/#moved=abc123")?.url)
        assertEquals("$rel/?go=online", t("BKART://OPEN/?go=online")?.url)
    }

    @Test fun everythingElseIsIgnored() {
        assertNull(t(null))
        assertNull(t(""))
        assertNull(t("bkart://other/?room=BCDF"))            // only bkart://open
        assertNull(t("bkart://open.evil.com/?room=BCDF"))
        assertNull(t("https://evil.com/?room=BCDF"))          // only the game's host
        assertNull(t("https://billionaire-kart.okgodoit.com.evil.com/"))
        assertNull(t("https://billionaire-kart.okgodoit.com:8443/"))   // no other port
        assertNull(t("https://user@billionaire-kart.okgodoit.com/"))
        assertNull(t("http://billionaire-kart.okgodoit.com/?room=BCDF"))   // never plain http
        assertNull(t("javascript:alert(1)"))
        assertNull(t("intent://open#Intent;scheme=bkart;end"))
        assertNull(t("bkart://open//evil.com/"))              // never another host through the path
        assertNull(t("bkart://open/../admin"))
        assertNull(t("bkart://open/s/./x"))
        assertNull(t("bkart://open/%2e%2e/admin"))
        assertNull(t("bkart://open/a\\b"))
        assertNull(t("bkart://open/?room=BC DF"))             // no spaces or controls
        assertNull(t("bkart://open/?room=BCDF\n"))
        assertNull(t("bkart://open/#moved=" + "a".repeat(Links.MAX_LINK)))
    }

    @Test fun aLinkOpensOnceNotAgainOnRestoreOrFromRecents() {
        assertEquals(android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY, Links.LAUNCHED_FROM_HISTORY)
        assertTrue(Links.isNewLaunch(restored = false, intentFlags = 0x10000000)) // NEW_TASK from a browser
        assertFalse(Links.isNewLaunch(restored = true, intentFlags = 0))          // rebuilt after process death
        assertFalse(Links.isNewLaunch(restored = false, intentFlags = 0x10000000 or Links.LAUNCHED_FROM_HISTORY))
        assertFalse(Links.isNewLaunch(restored = true, intentFlags = Links.LAUNCHED_FROM_HISTORY))
    }

    @Test fun onlyRoomAndOnlineLinksNeedTheLiveGame() {
        assertTrue(Links.wantsLive("$rel/?room=BCDF"))
        assertTrue(Links.wantsLive("$rel/?x=1&room=BCDF"))
        assertTrue(Links.wantsLive("$rel/?go=online"))
        assertFalse(Links.wantsLive("$rel/?room=ABCD"))       // vowels are never in a room code
        assertFalse(Links.wantsLive("$rel/?room=BCDFG"))
        assertFalse(Links.wantsLive("$rel/?c=abcdefghij"))
        assertFalse(Links.wantsLive("$rel/t/silicon-valley/"))
        assertFalse(Links.wantsLive("$rel/#room=BCDF"))
        assertFalse(Links.wantsLive(null))
    }

    /** Amendment 11: nav.goLive {url} takes only a game link on the live or production origin, checked like an App Link. */
    @Test fun aGoLiveLinkIsCheckedLikeALinkFromOutside() {
        fun g(raw: String?, live: String = dev) = Links.liveLink(raw, live)
        assertEquals("$dev/?room=BCDF", g("$dev/?room=BCDF"))
        assertEquals("$dev/?c=abc123defg", g("$dev/?c=abc123defg"))
        assertEquals("$dev/s/abc123defg", g("$dev/s/abc123defg"))
        assertEquals("$dev/#moved=xyz", g("$dev/#moved=xyz"))
        assertEquals("$dev/?room=BCDF", g("$rel/?room=BCDF")) // the production origin maps to this build's live origin
        assertEquals("$rel/?room=BCDF", g("$rel/?room=BCDF", rel))
        assertEquals("$dev/?room=BCDF", g("$dev?room=BCDF"))
        for (bad in listOf(
            null, "", "/?room=BCDF", "https://evil.example/?room=BCDF", "$dev.evil.example/?room=BCDF", "${dev}0/?room=BCDF",
            "http://localhost:5212/?room=BCDF", "https://billionaire-kart.okgodoit.com.evil.example/", "bkart://open/?room=BCDF",
            "$dev//evil.example/", "$dev/../x", "$dev/%2e%2e/x", "$dev/a\\b", "$dev/?room=BC DF", "$dev/\n",
            "javascript:alert(1)", "$rel@evil.example/", "$dev/" + "a".repeat(Links.MAX_LINK),
        )) assertNull(bad?.take(60), g(bad))
    }
}
