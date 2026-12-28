package com.okgodoit.billionairekart

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Base64

/** What share.open and media.saveImage accept (3.6.5): pictures checked byte by byte, names never paths. */
class ShareTest {
    private val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 1, 2, 3)
    private val png = byteArrayOf(0x89.toByte(), 'P'.code.toByte(), 'N'.code.toByte(), 'G'.code.toByte(), 13, 10, 26, 10, 0)
    private fun img(mime: String?, bytes: ByteArray?, name: String? = "card.jpg") = JSONObject().apply {
        if (mime != null) put("mime", mime)
        if (bytes != null) put("base64", Base64.getEncoder().encodeToString(bytes))
        if (name != null) put("name", name)
    }

    @Test fun aJpegOrPngIsTaken() {
        val j = Share.decodeImage(img("image/jpeg", jpeg, "billionaire-kart-1st.jpg"))
        assertNotNull(j); assertArrayEquals(jpeg, j!!.bytes); assertEquals("billionaire-kart-1st.jpg", j.name)
        assertEquals("card.png", Share.decodeImage(img("image/png", png, "card.jpg"))?.name) // the picture's own extension
        assertEquals("image/jpeg", Share.decodeImage(img("IMAGE/JPEG", jpeg))?.mime)
    }

    @Test fun anythingElseIsRefused() {
        assertNull(Share.decodeImage(img(null, jpeg)))
        assertNull(Share.decodeImage(img("image/gif", jpeg)))
        assertNull(Share.decodeImage(img("image/jpeg", png)))                      // bytes that are not what they say
        assertNull(Share.decodeImage(img("image/jpeg", null)))
        assertNull(Share.decodeImage(img("image/jpeg", ByteArray(0))))
        assertNull(Share.decodeImage(JSONObject().put("mime", "image/jpeg").put("base64", "not base64!")))
        assertNull(Share.decodeImage(JSONObject().put("mime", "image/jpeg").put("base64", "A".repeat(Share.IMAGE_MAX / 3 * 4 + 8))))
    }

    @Test fun aReelIsOnlyALocalMp4OrWebmWithMatchingContainer() {
        // First 64 bytes of each file from Chromium's canvas MediaRecorder.
        val mp4 = Base64.getDecoder().decode("AAAAJGZ0eXBpc29tAAACAGlzb21pc282aXNvMnZwMDltcDQxAAACt21vb3YAAAB4bXZoZAEAAAAAAAAA51fZCg==")
        val webm = Base64.getDecoder().decode("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAR6EU2bdLlNu4tTq4QVSalmUw==")
        val video = img("video/mp4", mp4, null).put("anchor", JSONObject().put("x", 12))
        assertArrayEquals(mp4, Share.decodeVideo(video)!!.bytes)
        assertEquals("billionaire-kart.webm", Share.decodeVideo(img("video/webm", webm, null))?.name)
        assertNull(Share.decodeImage(video))
        assertNull(Share.decodeVideo(img("video/mp4", webm, null)))
        assertNull(Share.decodeVideo(img("video/webm", mp4, null)))
        assertNull(Share.decodeVideo(img("video/mp4", mp4.copyOf(30), null)))
        assertNull(Share.decodeVideo(img("video/webm", webm.clone().apply { this[24] = 0 }, null)))
        assertNull(Share.decodeVideo(img("video/mpeg", mp4, null)))
        assertNull(Share.decodeVideo(img("video/mp4", mp4, "outside.mp4")))
        assertNull(Share.decodeVideo(video.put("url", "https://example.org/")))
        val invalid = JSONObject().put("mime", "video/mp4")
        assertNull(Share.decodeVideo(invalid.put("base64", "****")))
        assertNull(Share.decodeVideo(invalid.put("base64", "A".repeat(Share.VIDEO_BASE64_MAX + 4))))
        assertEquals(16 * 1024 * 1024 + 4096, Bridge.LIMITS["share.video"])
        assertEquals(4 * 1024 * 1024, Bridge.LIMITS["share.open"])
    }

    @Test fun namesAreNeverPaths() {
        assertEquals("passwd.jpg", Share.fileName("../../etc/passwd", "jpg"))
        assertEquals("x.jpg", Share.fileName("a\\b/x.png", "jpg"))
        assertEquals("billionaire-kart.jpg", Share.fileName(null, "jpg"))
        assertEquals("billionaire-kart.jpg", Share.fileName("..", "jpg"))
        assertEquals("billionaire-kart.png", Share.fileName("<>:*?.png", "png"))
        assertEquals(84, Share.fileName("a".repeat(500), "jpg").length)
    }

    @Test fun theReplySaysWhereItWentOnlyWhenThatIsKnown() {
        val known = Share.Outcome("shared", via = "com.whatsapp/.ContactPicker").value()
        assertEquals("shared", known.getString("result")); assertEquals("com.whatsapp/.ContactPicker", known.getString("via"))
        for (r in listOf("shared", "cancelled", "saved")) assertEquals("{\"result\":\"$r\"}", Share.Outcome(r).value().toString())
    }

    @Test fun onlyAWebLinkIsALink() {
        assertEquals("https://x.example/r/BCDF", Share.shareLink(" https://x.example/r/BCDF "))
        for (bad in listOf(null, "", "javascript:alert(1)", "http://x.example/", "bkart://open/")) assertNull(Share.shareLink(bad))
    }

    @Test fun theTextCarriesTheLink() {
        assertEquals("Join my room: BCDF\nhttps://x.example/?room=BCDF", Share.shareText("Join my room: BCDF", "https://x.example/?room=BCDF"))
        assertEquals("https://x.example/s/abc", Share.shareText(null, "https://x.example/s/abc"))
        assertEquals("Hello", Share.shareText(" Hello ", null))
        assertEquals("Hello", Share.shareText("Hello", "javascript:alert(1)"))     // only web links
        assertEquals("see https://x.example/a", Share.shareText("see https://x.example/a", "https://x.example/a"))
        assertNull(Share.shareText("  ", ""))
    }
}
