package com.okgodoit.billionairekart

import java.net.URLDecoder

/**
 * Links into the app (contract 3.6.3, 5.6). Every inbound form becomes one https URL on the live origin, which the
 * page routes (`parseGameLink` in src/platform/links.js decides what it means):
 * - App Link `https://billionaire-kart.okgodoit.com/<path>?<query>#<fragment>` → the same path on the live origin
 *   (identical in release; a debug build pointed at a local server maps it there), source `applink`;
 * - `bkart://open/<path>?<query>#<fragment>` → `<liveOrigin>/<path>?<query>#<fragment>`, source `scheme`.
 * Anything else is ignored. Plain Kotlin on strings (no android.net.Uri), so the JVM tests cover it.
 */
object Links {
    /** A #moved= save is at most 48 000 characters; anything longer is not one of ours. */
    const val MAX_LINK = 60_000
    private val SCHEME_FORM = Regex("^bkart://open(/[^?#]*)?(\\?[^#]*)?(#.*)?$", RegexOption.IGNORE_CASE)
    private val HTTPS_FORM = Regex("^https://([^/?#:@]+)(/[^?#]*)?(\\?[^#]*)?(#.*)?$", RegexOption.IGNORE_CASE)
    private val RELEASE_HOST = Origins.RELEASE_LIVE.removePrefix("https://")

    data class Link(val url: String, val source: String) {
        /** Only for native text before a page starts. The full URL still goes to the game, which
         * resolves regional aliases, saved preferences and any pack fallback at app.ready. */
        fun entryLanguage(): String? {
            val query = url.substringBefore('#').substringAfter('?', "")
            fun decode(s: String) = try { URLDecoder.decode(s, "UTF-8") } catch (_: IllegalArgumentException) { null }
            for (field in query.splitToSequence('&')) {
                if (decode(field.substringBefore('=')) == "lang") return decode(field.substringAfter('=', ""))
            }
            return null
        }
    }

    fun installedLanguage(request: String?, available: Collection<String>): String? {
        val tag = request?.takeIf { it.length in 1..100 }?.replace('_', '-') ?: return null
        return available.firstOrNull { it.equals(tag, ignoreCase = true) }
    }

    /** The link as a URL on [liveOrigin], or null when it is not a link into the game. */
    fun translate(raw: String?, liveOrigin: String): Link? {
        if (raw == null || raw.length > MAX_LINK || raw.any { it.code < 0x21 || it.code == 0x7f }) return null
        val path: String?
        val rest: String
        val source: String
        val s = SCHEME_FORM.find(raw)
        if (s != null) {
            path = s.groupValues[1]
            rest = s.groupValues[2] + s.groupValues[3]
            source = "scheme"
        } else {
            val h = HTTPS_FORM.find(raw) ?: return null
            if (!h.groupValues[1].equals(RELEASE_HOST, ignoreCase = true)) return null
            path = h.groupValues[2]
            rest = h.groupValues[3] + h.groupValues[4]
            source = "applink"
        }
        val p = path.ifEmpty { "/" }
        // never another host (//evil), never a step out of the site (/../, /./, %2e%2e)
        if (p.startsWith("//") || p.split('/').any { it == "." || it == ".." } || p.contains("%2e", ignoreCase = true) ||
            p.contains('\\')) return null
        return Link(liveOrigin + p + rest, source)
    }

    /** The game's own address, and what a link there can ask for (`parseGameLink`). */
    private val GAME_QUERY = Regex("[?&](room|c|go|race|racer)=[^&]")
    private val CARD = Regex("/(?:s/[A-Za-z0-9]{10,16}|r/[BCDFGHJKLMNPQRSTVWXZ]{4})\\.jpg")

    /** The front page and the image itself belong in the browser. A tap on the invitation opens the game. */
    fun isWebsite(raw: String?): Boolean {
        val h = HTTPS_FORM.find(raw ?: return false) ?: return false
        val (host, path, query, fragment) = h.destructured
        if (!host.equals(RELEASE_HOST, ignoreCase = true)) return false
        if (CARD.matches(path)) return true
        return (path.isEmpty() || path == "/") && !GAME_QUERY.containsMatchIn(query) && !fragment.startsWith("#moved=")
    }

    /**
     * `update.use {url}`: where the new version of the game should carry on. Checked exactly as a link from outside: it must be on the live origin or the production origin,
     * and pass [translate]'s rules for an App Link with the same path, query, and fragment. Returns it on [liveOrigin],
     * or null.
     */
    fun liveLink(raw: String?, liveOrigin: String): String? {
        if (raw == null) return null
        val rest = when {
            sameOrigin(raw, liveOrigin) -> raw.substring(liveOrigin.length)
            sameOrigin(raw, Origins.RELEASE_LIVE) -> raw.substring(Origins.RELEASE_LIVE.length)
            else -> return null
        }
        return translate(Origins.RELEASE_LIVE + rest, liveOrigin)?.url
    }

    /** [raw] starts with exactly [origin], followed by its path, query, fragment, or nothing. */
    private fun sameOrigin(raw: String, origin: String): Boolean =
        raw.startsWith(origin) && (raw.length == origin.length || raw[origin.length] in "/?#")

    /** Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY (a relaunch from Recents hands back the task's first intent). */
    const val LAUNCHED_FROM_HISTORY = 0x00100000

    /**
     * Whether the intent onCreate sees is a new link to open: not when the activity is being rebuilt from saved state
     * (process death, a configuration change) and not when the player reopened the app from Recents.
     */
    fun isNewLaunch(restored: Boolean, intentFlags: Int): Boolean =
        !restored && (intentFlags and LAUNCHED_FROM_HISTORY) == 0
}
