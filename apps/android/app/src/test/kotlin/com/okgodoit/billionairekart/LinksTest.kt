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

    @Test fun launchLanguageNeverReplacesTheDestinationOrOtherParameters() {
        val available = listOf("en", "es", "vi", "zh-Hant", "pt-BR", "ar")
        for ((rest, early) in listOf(
            "/play?lang=es" to "es", "/play/?lang=vi&room=BCDF&i=abcdefghij" to "vi",
            "/?race=davos&quick=1&lang=pt_BR" to "pt-BR", "/r/BCDF?lang=zh%2DHant" to "zh-Hant",
            "/s/abcdefghij?lang=ES&lang=vi" to "es", "/pad/?lang=auto#BCDF" to null,
            "/?lang=ar#moved=a%2Bb" to "ar", "/play?lang=es-MX" to null, // regional match belongs to the game
            "/play?lang=bad%2&lang=es" to null, "/play?lang&lang=vi" to null,
            "/play#?lang=vi" to null, "/play?lang=..%2Fes" to null, "/play?lang=xx" to null,
        )) {
            for (origin in listOf(rel, "bkart://open")) {
                val link = t(origin + rest, dev)!!
                assertEquals(dev + rest, link.url)
                assertEquals(dev + rest, Links.liveLink(link.url, dev))
                assertEquals(rest, early, Links.installedLanguage(link.entryLanguage(), available))
                assertFalse(Links.isWebsite(origin + rest))
            }
        }
        assertTrue(Links.isWebsite("$rel/?lang=vi")) // the localized marketing homepage still belongs in the browser
        assertNull(t("bkart://user@open/play?lang=es"))
        assertNull(t("bkart://open:80/play?lang=vi"))
        assertNull(t("https://user@billionaire-kart.okgodoit.com/play?lang=es"))
    }

    @Test fun appLinksKeepPathQueryAndFragment() {
        assertEquals(Links.Link("$rel/?room=BCDF", "applink"), t("$rel/?room=BCDF"))
        assertEquals(Links.Link("$rel/s/abcDEF1234", "applink"), t("$rel/s/abcDEF1234"))
        assertEquals(Links.Link("$rel/t/silicon-valley/", "applink"), t("$rel/t/silicon-valley/"))
        assertEquals(Links.Link("$rel/play?room=BCDF", "applink"), t("$rel/play?room=BCDF"))
        assertEquals("$rel/?c=abcdefghij#x", t("$rel/?c=abcdefghij#x")?.url)
        assertEquals(Links.Link("$rel/r/BCDF", "applink"), t("$rel/r/BCDF"))
        assertEquals("the code on a TV, for a phone that becomes a controller", Links.Link("$rel/pad/#BCDF", "applink"), t("$rel/pad/#BCDF"))
        assertEquals("$rel/", t(rel)?.url) // no path at all is the root
        assertEquals("$rel/?room=BCDF", t("HTTPS://Billionaire-Kart.OkGoDoIt.com/?room=BCDF")?.url)
    }

    @Test fun whoInvitedSurvives() {
        for (rest in listOf("/?room=BCDF&i=abcdefghij", "/s/abcDEF1234?i=abcdefghij")) {
            assertEquals(rel + rest, t(rel + rest)?.url)
            assertEquals(rel + rest, t("bkart://open$rest")?.url)
            assertEquals(dev + rest, Links.liveLink(dev + rest, dev))
            assertFalse(Links.isWebsite(rel + rest))
        }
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

    @Test fun theWebsitesFrontPageIsNotALinkIntoTheGame() {
        for (site in listOf(rel, "$rel/", "$rel/?utm_source=x", "$rel/#tracks", "$rel/?room=")) assertTrue(site, Links.isWebsite(site))
        for (game in listOf("$rel/?room=BCDF", "$rel/?a=1&c=abcdefghij", "$rel/?go=online", "$rel/?race=davos", "$rel/#moved=abc",
            "$rel/play", "$rel/play?room=BCDF", "$rel/s/abcDEF1234", "$rel/t/davos/", "bkart://open/", "https://evil.com/", null))
            assertFalse(game.toString(), Links.isWebsite(game))
    }

    @Test fun aLinkOpensOnceNotAgainOnRestoreOrFromRecents() {
        assertEquals(android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY, Links.LAUNCHED_FROM_HISTORY)
        assertTrue(Links.isNewLaunch(restored = false, intentFlags = 0x10000000)) // NEW_TASK from a browser
        assertFalse(Links.isNewLaunch(restored = true, intentFlags = 0))          // rebuilt after process death
        assertFalse(Links.isNewLaunch(restored = false, intentFlags = 0x10000000 or Links.LAUNCHED_FROM_HISTORY))
        assertFalse(Links.isNewLaunch(restored = true, intentFlags = Links.LAUNCHED_FROM_HISTORY))
    }

    @Test fun olderAndroidSendsCardPicturesToTheBrowserAndStillOpensTheInvitationInTheApp() {
        for (path in listOf("/s/abcDEF1234", "/r/BCDF")) {
            assertTrue(Links.isWebsite("$rel$path.jpg?from=chat"))
            assertFalse(Links.isWebsite("$rel$path"))
            assertFalse(Links.isWebsite("https://elsewhere.example$path.jpg"))
            assertFalse(Links.isWebsite("$rel$path.jpg/extra"))
        }
    }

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
