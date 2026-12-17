package com.okgodoit.billionairekart

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.content.Context
import android.os.Build
import android.os.Handler
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ExecutorService
import kotlin.concurrent.thread

/** The Android parts of [ProblemLog]: where it keeps its files, how it sends, and what the system knows of the run before. */
object Problems {
    private const val TAG = "BKShell"
    private var watched: ProblemLog? = null

    fun start(context: Context, cfg: ShellConfig, versions: GameVersions, form: String, writer: ExecutorService, main: Handler, onChange: () -> Unit): ProblemLog {
        val log = ProblemLog(context.noBackupFilesDir,
            disk = { fn -> try { writer.execute(fn) } catch (_: Exception) { fn() } }, // the writer stops with the activity
            after = { ms, fn -> Runnable(fn).let { r -> main.postDelayed(r, ms); { main.removeCallbacks(r) } } },
            post = { text, done -> send(cfg.liveOrigin + "/api/problem", text) { status -> main.post { done(status) } } },
            facts = { facts(versions, form) }, log = { Log.i(TAG, "problem: $it") })
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) exits(context, log, main) else log.lookBack(null, recorded = false)
        // lookBack can add a report synchronously. The bridge does not exist yet and its first snapshot
        // already takes those reports. Only later changes need to refresh it.
        log.onChange = onChange
        log.state("active")
        log.giveTime()
        if (watched == null) {
            val before = Thread.getDefaultUncaughtExceptionHandler()
            Thread.setDefaultUncaughtExceptionHandler { t, e ->
                try { watched?.crashing(e) } finally { before?.uncaughtException(t, e) } // always let Android do its part
            }
        }
        watched = log
        return log
    }

    /** The app's own process before this one. The renderers have entries and names of their own. */
    @androidx.annotation.RequiresApi(Build.VERSION_CODES.R)
    private fun exits(context: Context, log: ProblemLog, main: Handler) {
        try {
            val e = context.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(context.packageName, 0, 16).firstOrNull { it.processName == context.packageName }
            val end = e?.let {
                Exits.read(it.timestamp, it.reason, it.status, it.importance <= RunningAppProcessInfo.IMPORTANCE_VISIBLE,
                    mapOf("app_mb" to (it.rss / 1024)))
            }
            if (!log.lookBack(end, recorded = true)) return
            // a crash in native code and an app that stood still come with a trace, which can be long: read apart
            if (e != null && (e.reason == 5 || e.reason == 6)) thread(name = "exit-trace", isDaemon = true) {
                val text = try { e.traceInputStream?.use { s -> s.readNBytesUpTo(400_000).toString(Charsets.UTF_8) } } catch (_: Exception) { null }
                val stack = Exits.stack(text ?: "")
                if (stack.isNotEmpty()) main.post {
                    log.note(if (e.reason == 6) "app_hang" else "app_crash", JSONObject().put("message", end?.reason).put("stack", stack).put("top", stack.lines().first()), e.timestamp)
                }
            }
        } catch (e: Exception) { Log.w(TAG, "problem: exit reasons: ${e.message}") }
    }

    private fun java.io.InputStream.readNBytesUpTo(max: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(16_384)
        while (out.size() < max) { val n = read(buffer); if (n < 0) break; out.write(buffer, 0, n) }
        return out.toByteArray()
    }

    /** How the page's renderer ended, and what memory the device had then. */
    fun renderer(context: Context, detail: RenderProcessGoneDetail, away: Boolean, screen: String?): JSONObject {
        val m = ActivityManager.MemoryInfo().also { context.getSystemService(ActivityManager::class.java).getMemoryInfo(it) }
        // not a crash of its own: the system ended it, which it does for memory
        return JSONObject().put("reason", if (detail.didCrash()) "crashed" else "taken by the system").put("away", away).put("screen", screen ?: JSONObject.NULL)
            .put("left_mb", m.availMem shr 20).put("low", m.lowMemory)
    }

    private fun facts(versions: GameVersions, form: String) = JSONObject().put("os", "android").put("form", form).put("version", BuildConfig.VERSION_NAME).put("build", versions.running.sha)
        .put("model", Build.MODEL).put("maker", Build.MANUFACTURER).put("osVersion", Build.VERSION.RELEASE).put("emulator", Build.HARDWARE in setOf("ranchu", "goldfish"))

    private fun send(url: String, text: String, done: (Int) -> Unit) = thread(name = "problems", isDaemon = true) {
        val status = try {
            (URL(url).openConnection() as HttpURLConnection).run {
                instanceFollowRedirects = false; connectTimeout = 10_000; readTimeout = 10_000; requestMethod = "POST"; doOutput = true
                setRequestProperty("Content-Type", "text/plain")
                try { outputStream.use { it.write(text.toByteArray()) }; responseCode } finally { disconnect() }
            }
        } catch (_: Exception) { 0 }
        done(status)
    }.let { }
}
