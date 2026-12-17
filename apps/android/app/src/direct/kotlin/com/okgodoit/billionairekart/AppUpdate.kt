package com.okgodoit.billionairekart

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

/** `/download/android.json` on the site, in the same form as for the computers: the newest app there is to download. */
data class AppRelease(val version: String, val build: Int, val url: String, val sha256: String, val size: Long) {
    companion object {
        const val MAX_BYTES = 500L shl 20
        private val HASH = Regex("[0-9a-f]{64}")

        /** Null unless all of it is right. The file has to be on the same site, or on GitHub, where large files live. */
        fun read(text: String, origin: String): AppRelease? = try {
            val o = JSONObject(text)
            val url = o.getString("url").let { if (it.startsWith("/") && !it.startsWith("//")) origin + it else it }
            AppRelease(o.getString("version").take(20), o.getInt("build"), url, o.getString("sha256").lowercase(), o.getLong("size"))
                .takeIf { HASH.matches(it.sha256) && it.build > 0 && it.size in 1..MAX_BYTES && (url.startsWith("$origin/") || url.startsWith("https://github.com/")) }
        } catch (e: Exception) { null }
    }
}

/**
 * The app as a whole, not the game inside it, which updates by itself ([GameVersions]): a new shell comes perhaps a few
 * times a year. Looks once a day, never in a race, and says nothing when it finds nothing. The new app is fetched quietly
 * over Wi-Fi, checked, and then
 * - installed while the player is elsewhere, when Android lets this app do that (it was the one that installed the app
 *   that is running, Android 12 and later), so nobody ever sees it;
 * - otherwise offered at the title, with Update and Later. Android asks the rest.
 * Android itself takes only an app with the same signature.
 */
class AppUpdate(private val activity: ComponentActivity, private val host: DistributionHost) {
    private val prefs = activity.getSharedPreferences("app-update", Context.MODE_PRIVATE)
    private val file = File(activity.cacheDir, "update/app.apk")
    private var ready: AppRelease? = null
    private var busy = false
    private var installing = false
    private var offered = false
    @Volatile private var closed = false

    private val answer = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            when (val status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    @Suppress("DEPRECATION") val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                    if (ask == null || !offered) { // not without the player after all: offered the next time
                        installing = false
                        prefs.edit().putBoolean("ask", true).apply()
                    } else try { activity.startActivity(ask) } catch (e: Exception) { installing = false }
                }
                PackageInstaller.STATUS_SUCCESS -> Log.i(TAG, "app update: installed")
                else -> { installing = false; Log.i(TAG, "app update: not installed ($status ${i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)})") }
            }
        }
    }

    init {
        ContextCompat.registerReceiver(activity, answer, IntentFilter(ACTION), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    /** The page came to a screen. [asked]: the player wants to go online, and only a newer app can. */
    fun look(asked: Boolean = false) {
        if (host.racing || installing) return
        val r = ready
        if (r != null) return offer(r, asked)
        val now = System.currentTimeMillis()
        if (busy || (!asked && now - prefs.getLong("at", 0) in 0 until (if (prefs.getBoolean("waiting", false)) SOON_MS else DAY_MS))) return
        busy = true
        val metered = host.metered && !asked
        thread(name = "app-update", isDaemon = true, priority = Thread.MIN_PRIORITY) {
            var found: AppRelease? = null
            var waiting = false
            try {
                found = AppRelease.read(String(fetch(host.origin + "/download/android.json", 64 * 1024L) ?: ByteArray(0)), host.origin)?.takeIf { it.build > BuildConfig.VERSION_CODE }
                if (found == null) file.delete()
                else if (!whole(found)) {
                    if (metered) { waiting = true; found = null } else { bring(found); if (!whole(found)) throw IOException("not the file that was promised") }
                }
            } catch (e: Exception) { Log.i(TAG, "app update: ${e.message}"); found = null; waiting = host.racing || closed }
            host.post {
                busy = false
                // found: looked up again at the next launch, when the file is here already. waiting: for Wi-Fi, or a race's end
                prefs.edit().putLong("at", if (found != null) 0 else now).putBoolean("waiting", waiting).apply()
                if (found == null) return@post
                Log.i(TAG, "app update: ${found.version} (${found.build}) is here")
                ready = found
                offer(found, asked)
            }
        }
    }

    /** Android installs it without a question: on 12 and later, when this very app installed the one that is running. */
    private val quiet get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !prefs.getBoolean("ask", false) &&
        activity.packageManager.canRequestPackageInstalls() &&
        try { activity.packageManager.getInstallSourceInfo(activity.packageName).installingPackageName == activity.packageName } catch (e: Exception) { false }

    private fun offer(r: AppRelease, asked: Boolean) {
        if (host.racing || closed) return
        if (!asked && (quiet || !host.onTitle || prefs.getInt("later", 0) == r.build && System.currentTimeMillis() - prefs.getLong("laterAt", 0) < LATER_MS)) return
        host.offer(activity.getString(R.string.app_new_line, r.version),
            yes = { offered = true; install(r) },
            no = { prefs.edit().putInt("later", r.build).putLong("laterAt", System.currentTimeMillis()).apply() })
    }

    /** The player is elsewhere: the moment to change the app under them, unless friends wait in a room. */
    fun left() {
        val r = ready ?: return
        if (!installing && quiet) { offered = false; install(r) }
    }

    private fun install(r: AppRelease) {
        installing = true
        thread(name = "app-install", isDaemon = true) {
            try {
                val installer = activity.packageManager.packageInstaller
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                    setAppPackageName(activity.packageName)
                    setSize(r.size)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction( // pressed Update: Android shows what happens to the game that is about to close
                        if (offered) PackageInstaller.SessionParams.USER_ACTION_REQUIRED else PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
                val id = installer.createSession(params)
                installer.openSession(id).use { session ->
                    session.openWrite("app", 0, r.size).use { out -> file.inputStream().use { it.copyTo(out, 1 shl 16) }; session.fsync(out) }
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
                    session.commit(PendingIntent.getBroadcast(activity, 2, Intent(ACTION).setPackage(activity.packageName), flags).intentSender)
                }
            } catch (e: Exception) {
                Log.w(TAG, "app update: ${e.message}")
                host.post { installing = false }
            }
        }
    }

    private fun whole(r: AppRelease): Boolean {
        if (file.length() != r.size) return false
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { val buf = ByteArray(1 shl 16); while (true) { val n = it.read(buf); if (n < 0) break; digest.update(buf, 0, n) } }
        return digest.digest().joinToString("") { "%02x".format(it) } == r.sha256
    }

    private fun bring(r: AppRelease) {
        file.parentFile?.mkdirs()
        open(r.url) { c ->
            if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
            var left = r.size
            file.outputStream().use { out -> c.inputStream.use { val buf = ByteArray(1 shl 16)
                while (true) {
                    if (closed || host.racing) throw IOException("later")
                    val n = it.read(buf); if (n < 0) break
                    left -= n; if (left < 0) throw IOException("too big")
                    out.write(buf, 0, n)
                }
            } }
        }
    }

    /** A small file, or null when there is none yet (404). */
    private fun fetch(url: String, max: Long): ByteArray? {
        var out: ByteArray? = null
        open(url) { c ->
            if (c.responseCode == 404) return@open
            if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
            out = c.inputStream.use { it.readBytes() }.takeIf { it.size <= max }
        }
        return out
    }

    private fun open(url: String, use: (HttpURLConnection) -> Unit) {
        val c = URL(url).openConnection() as HttpURLConnection
        try { c.connectTimeout = 15_000; c.readTimeout = 30_000; c.useCaches = false; use(c) } finally { c.disconnect() }
    }

    fun close() {
        closed = true
        try { activity.unregisterReceiver(answer) } catch (_: Exception) {}
    }

    private companion object {
        const val TAG = "BKShell"
        const val ACTION = "com.okgodoit.billionairekart.APP_UPDATE"
        const val DAY_MS = 24 * 3_600_000L
        const val SOON_MS = 600_000L
        const val LATER_MS = 3 * DAY_MS
    }
}
