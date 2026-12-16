package com.okgodoit.billionairekart

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The feed that tells a downloaded app of a newer one. */
class AppReleaseTest {
    private val site = "https://site"
    private fun feed(url: String = "/download/BillionaireKart.apk", sha: String = "a".repeat(64), build: Any = 1234, size: Any = 90_000_000) =
        """{"version":"1.1.0","build":$build,"url":"$url","sha256":"$sha","size":$size,"name":"BillionaireKart.apk","pub_date":"2026-12-16T00:00:00Z"}"""

    @Test fun onlyAWholeFeedFromOurOwnPlacesCounts() {
        val r = AppRelease.read(feed(), site)!!
        assertEquals("https://site/download/BillionaireKart.apk", r.url); assertEquals(1234, r.build); assertEquals("1.1.0", r.version)
        assertEquals("https://github.com/x/y.apk", AppRelease.read(feed("https://github.com/x/y.apk"), site)?.url)
        for (bad in listOf("", "<html>", "{}", feed("https://elsewhere.example/a.apk"), feed("//elsewhere.example/a.apk"), feed("https://site.evil/a.apk"), feed("http://site/a.apk"),
            feed(sha = "short"), feed(build = 0), feed(size = 0), feed(size = 1L shl 40))) assertNull(bad, AppRelease.read(bad, site))
    }
}
