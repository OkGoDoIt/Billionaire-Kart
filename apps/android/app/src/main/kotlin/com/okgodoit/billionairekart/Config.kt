package com.okgodoit.billionairekart

import android.content.Intent
import android.net.Uri

/** Origins and launch settings (architecture 3.4, 5.1, 10.2). */
object Origins {
    const val RELEASE_LIVE = "https://billionaire-kart.okgodoit.com"
    const val BUNDLED = "https://appassets.androidplatform.net"
    private val DEBUG_LIVE = Regex("^http://localhost:\\d{2,5}$")

    fun isDebugLive(origin: String) = DEBUG_LIVE.matches(origin)

    /** `scheme://host[:port]` of a URL, or null for anything without a host (data:, about:, javascript:, ...). */
    fun of(url: String?): String? = url?.let { of(Uri.parse(it)) }

    fun of(uri: Uri): String? {
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host?.lowercase() ?: return null
        val port = uri.port
        val default = (scheme == "https" && port == 443) || (scheme == "http" && port == 80)
        return if (port == -1 || default) "$scheme://$host" else "$scheme://$host:$port"
    }
}

/**
 * Which server this launch talks to. Release builds always use the production origin and ignore every override. Debug builds
 * take the Gradle properties baked into BuildConfig, and also accept the same overrides as intent extras so one debug
 * APK can be pointed at another port or forced to the bundle without a rebuild:
 *   adb shell am start -n com.okgodoit.billionairekart/.MainActivity --es bkLiveUrl http://localhost:5299
 *   --es bkGameFrom http://localhost:5210 --ez bkGameUpdates false --es bkStartPath /__debug/bridge.html --ei bkMinWebView 999
 */
data class ShellConfig(
    val liveOrigin: String,
    /** Debug: run the game's files from this local server instead of the device, so an edit shows on reload. */
    val gameFrom: String?,
    val updates: Boolean,
    val startPath: String,
    val debug: Boolean,
    val minWebViewMajor: Int,
    /** Start the web engine ahead of the first WebView; debug builds can go without, to compare. */
    val earlyEngine: Boolean = true,
) {
    /** Exact origins the bridge and the navigation lock accept (3.4). */
    val allowedOrigins: Set<String> = setOf(Origins.BUNDLED) // the only place a page of the game ever comes from

    companion object {
        const val MIN_WEBVIEW_MAJOR = 111

        fun from(intent: Intent?): ShellConfig {
            val debug = BuildConfig.DEBUG
            if (!debug) return ShellConfig(Origins.RELEASE_LIVE, null, BuildConfig.GAME_UPDATES, "", false, MIN_WEBVIEW_MAJOR)
            var live = BuildConfig.LIVE_ORIGIN.trimEnd('/')
            var gameFrom: String? = null
            var updates = BuildConfig.GAME_UPDATES
            var startPath = BuildConfig.START_PATH
            var minWebView = MIN_WEBVIEW_MAJOR
            if (intent != null) {
                intent.getStringExtra("bkLiveUrl")?.trim()?.trimEnd('/')?.let {
                    if (Origins.isDebugLive(it) || it == Origins.RELEASE_LIVE) live = it
                }
                gameFrom = intent.getStringExtra("bkGameFrom")?.trim()?.trimEnd('/')?.takeIf { Origins.isDebugLive(it) }
                if (intent.hasExtra("bkGameUpdates")) updates = updates && intent.getBooleanExtra("bkGameUpdates", true)
                intent.getStringExtra("bkStartPath")?.let { if (it.isEmpty() || it.startsWith("/")) startPath = it }
                if (intent.hasExtra("bkMinWebView")) minWebView = intent.getIntExtra("bkMinWebView", MIN_WEBVIEW_MAJOR)
            }
            val early = intent?.getBooleanExtra("bkEarlyEngine", true) ?: true
            if (!Origins.isDebugLive(live)) live = Origins.RELEASE_LIVE
            return ShellConfig(live, gameFrom, updates && gameFrom == null, startPath, true, minWebView, early)
        }
    }
}
