package com.okgodoit.billionairekart

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import kotlin.system.exitProcess

/**
 * When the app last started itself again because the game had lost its picture: at most once in [GAP_MS] by itself, and
 * sooner than that the player is asked, as on the desktop (apps/desktop/graphics.js).
 */
class Restarts(dir: File, private val now: () -> Long = System::currentTimeMillis) {
    private val file = File(dir, "restart.json")

    /** Whether the app may do it now. That is on the disk before this answers, because the process ends next: an app that
     *  cannot write it down does not start itself again, or it could go on doing so. */
    fun may(): Boolean {
        val last = try { JSONObject(file.readText()).getLong("at") } catch (_: Exception) { 0 }
        if (now() - last in 0 until GAP_MS) return false
        return try {
            file.parentFile?.mkdirs()
            FileOutputStream(file).use { it.write(JSONObject().put("at", now()).toString().toByteArray()); it.fd.sync() }
            true
        } catch (_: Exception) { false }
    }

    companion object { const val GAP_MS = 10 * 60_000L }
}

/**
 * Ends the app's process and starts the app in a new one. The graphics code of a WebView, and Chromium's list of pages that
 * may not draw any more, live in the app's own process, so neither a new page nor a new WebView brings a lost picture back.
 *
 * This activity has a process of its own (AndroidManifest.xml). It is in front the whole time, so Android lets it start the
 * game. It waits for Android to notice that the old process has ended, or the game would be started in that one. A player
 * who leaves meanwhile is left alone: this is over then (noHistory), and the app's icon starts the game as ever.
 */
class RestartActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private val old by lazy { intent.getIntExtra(OLD, 0) }
    private var looks = 0

    private val next = object : Runnable {
        override fun run() {
            val there = getSystemService(ActivityManager::class.java).runningAppProcesses.orEmpty().any { it.pid == old }
            if (there && ++looks < LOOKS) { main.postDelayed(this, LOOK_MS); return }
            startActivity(Intent(intent).setClass(this@RestartActivity, MainActivity::class.java)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
            finish()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Process.killProcess(old)
    }

    override fun onResume() {
        super.onResume()
        main.post(next)
    }

    override fun onPause() {
        main.removeCallbacks(next)
        super.onPause()
    }

    override fun onDestroy() {
        super.onDestroy()
        if (isFinishing) exitProcess(0)
    }

    companion object {
        private const val OLD = "bk.old"
        private const val LOOK_MS = 50L
        private const val LOOKS = 60

        /** [link]: where the game goes on, on [origin], or null for the title. */
        fun intent(from: Activity, link: String?, origin: String): Intent {
            val i = if (link == null) Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER) else Intent(Intent.ACTION_VIEW, Uri.parse("bkart://open" + link.removePrefix(origin)))
            if (BuildConfig.DEBUG) from.intent.extras?.let(i::putExtras) // the switches of ShellConfig
            return i.setClass(from, RestartActivity::class.java).putExtra(OLD, Process.myPid())
        }
    }
}
