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
 * What this launch loads. Release builds always use the production origin and ignore every override. Debug builds
 * take the Gradle properties baked into BuildConfig, and also accept the same overrides as intent extras so one debug
 * APK can be pointed at another port or forced to the bundle without a rebuild:
 *   adb shell am start -n com.okgodoit.billionairekart/.MainActivity --es bkLiveUrl http://localhost:5299
 *   --ez bkForceBundled true --es bkStartPath /__debug/bridge.html --ei bkMinWebView 999
 */
data class ShellConfig(
    val liveOrigin: String,
    val forceBundled: Boolean,
    val startPath: String,
    val debug: Boolean,
    val minWebViewMajor: Int,
) {
    /** Exact origins the bridge and the navigation lock accept (3.4). */
    val allowedOrigins: Set<String> =
        buildSet {
            add(Origins.RELEASE_LIVE)
            add(Origins.BUNDLED)
            if (debug && Origins.isDebugLive(liveOrigin)) add(liveOrigin)
        }

    companion object {
        const val MIN_WEBVIEW_MAJOR = 111

        fun from(intent: Intent?): ShellConfig {
            val debug = BuildConfig.DEBUG
            if (!debug) return ShellConfig(Origins.RELEASE_LIVE, false, "", false, MIN_WEBVIEW_MAJOR)
            var live = BuildConfig.LIVE_ORIGIN.trimEnd('/')
            var forceBundled = BuildConfig.FORCE_BUNDLED
            var startPath = BuildConfig.START_PATH
            var minWebView = MIN_WEBVIEW_MAJOR
            if (intent != null) {
                intent.getStringExtra("bkLiveUrl")?.trim()?.trimEnd('/')?.let {
                    if (Origins.isDebugLive(it) || it == Origins.RELEASE_LIVE) live = it
                }
                if (intent.hasExtra("bkForceBundled")) forceBundled = intent.getBooleanExtra("bkForceBundled", false)
                intent.getStringExtra("bkStartPath")?.let { if (it.isEmpty() || it.startsWith("/")) startPath = it }
                if (intent.hasExtra("bkMinWebView")) minWebView = intent.getIntExtra("bkMinWebView", MIN_WEBVIEW_MAJOR)
            }
            if (!Origins.isDebugLive(live)) live = Origins.RELEASE_LIVE
            return ShellConfig(live, forceBundled, startPath, true, minWebView)
        }
    }
}
