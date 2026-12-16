package com.okgodoit.billionairekart

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import kotlin.concurrent.thread
import kotlin.math.roundToInt

/**
 * What the game runs on, for its play statistics: the answer to `device.info`, and `device.changed` while something in it
 * changes (docs/native/amendments.md, "What the game runs on").
 *
 * Nothing here runs before a page first asks, so a player who turned statistics off costs nothing; the one exception is
 * the clock at the first load. Every field is optional: what cannot be known is left out, never guessed. No permission
 * beyond the ones the app has, no Android ID or other identifier, no name of the device or the carrier.
 *
 * Called on the main thread; the first answer is put together on a thread of its own.
 */
class DeviceInfo(private val context: Context, private val versions: GameVersions, send: (JSONObject) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val changes = Changes(SystemClock::elapsedRealtime, { ms, fn -> main.postDelayed(fn, ms) }) { send(JSONObject(it)) }
    private val network = context.getSystemService(ConnectivityManager::class.java)
    private val power = context.getSystemService(PowerManager::class.java)
    /** The default network; null when there is none. */
    private var link: NetworkCapabilities? = null
    private var watching = false
    private var closed = false

    /** A page is asked to load: the first time in this process ends the launch. */
    fun loading() {
        if (launchMs == null) launchMs = launch(Process.getStartElapsedRealtime(), SystemClock.elapsedRealtime())
    }

    /** A new document: it hears of changes once it has asked. */
    fun pageStarted() = changes.page(null)

    /** [refreshHz]: the fastest the screen can be. [reply] comes on the main thread. */
    fun answer(refreshHz: Float?, reply: (JSONObject) -> Unit) {
        val copy = copy(versions)
        val checked = versions.checked
        thread(name = "device-info", isDaemon = true) {
            val v = LinkedHashMap<String, Any?>()
            // each group for itself: a maker's Android that throws in one costs only that one
            fun add(fn: () -> Map<String, Any?>) { try { v.putAll(fn()) } catch (e: Exception) { Log.w(TAG, "device.info: ${e.message}") } }
            add {
                mapOf("model" to Build.MODEL, "maker" to Build.MANUFACTURER, "osVersion" to Build.VERSION.RELEASE, "apiLevel" to Build.VERSION.SDK_INT,
                    "arch" to arch(Build.SUPPORTED_ABIS.firstOrNull()), "refreshHz" to refreshHz?.roundToInt()?.takeIf { it > 0 },
                    "launchMs" to launchMs?.takeIf { it >= 0 }, "copy" to copy, "emulator" to if (Build.HARDWARE in EMULATORS) true else null,
                    "update" to checked?.let { (result, at) -> mapOf("result" to result, "at" to at) })
            }
            add { mapOf("memoryMb" to ActivityManager.MemoryInfo().also { activities().getMemoryInfo(it) }.totalMem.shr(20).takeIf { it > 0 }) }
            add { battery() }
            add { mapOf("installer" to installer(installedBy(), BuildConfig.STORE)) }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) add { mapOf("lastExit" to lastExit()) }
            var now: NetworkCapabilities? = null
            add {
                now = network?.activeNetwork?.let { network.getNetworkCapabilities(it) }
                // "on, but not for this app" counts as on
                mapOf("dataSaver" to network?.let { it.restrictBackgroundStatus != ConnectivityManager.RESTRICT_BACKGROUND_STATUS_DISABLED })
            }
            main.post {
                if (closed) return@post
                if (!watching) {
                    link = now
                    watch()
                }
                val state = state()
                changes.page(state)
                reply(JSONObject(known(v + state)))
            }
        }
    }

    /** What can change while the game runs, as it is now. */
    private fun state(): Map<String, Any> = known(mapOf(
        "network" to if (network == null) null else kind(link?.let { l -> { l.hasTransport(it) } }),
        "metered" to link?.let { !it.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) },
        "lowPower" to power?.isPowerSaveMode,
        "thermal" to if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) power?.let { word(it.currentThermalStatus) } else null,
    ))

    private fun look() { if (!closed) changes.saw(state()) }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(n: Network, caps: NetworkCapabilities) { link = caps; look() }
        override fun onLost(n: Network) { link = null; look() }
    }
    private val powerSave = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) = look()
    }
    /** A PowerManager.OnThermalStatusChangedListener, which Android 8 and 9 do not know. */
    private var thermal: Any? = null

    /** From the first request on. */
    private fun watch() {
        watching = true
        try {
            network?.registerDefaultNetworkCallback(networkCallback, main)
            context.registerReceiver(powerSave, IntentFilter(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED))
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                thermal = PowerManager.OnThermalStatusChangedListener { look() }.also { power?.addThermalStatusListener(context.mainExecutor, it) }
            }
        } catch (e: Exception) { Log.w(TAG, "device.changed: ${e.message}") } // too many callbacks: the answer still stands
    }

    fun close() {
        closed = true
        if (!watching) return
        try { network?.unregisterNetworkCallback(networkCallback) } catch (_: Exception) {}
        try { context.unregisterReceiver(powerSave) } catch (_: Exception) {}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) (thermal as? PowerManager.OnThermalStatusChangedListener)?.let { power?.removeThermalStatusListener(it) }
    }

    private fun activities() = context.getSystemService(ActivityManager::class.java)

    /** The last battery broadcast, which Android keeps: no permission, and nothing to wait for. */
    private fun battery(): Map<String, Any?> {
        val i = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return emptyMap()
        return battery(i.getBooleanExtra(BatteryManager.EXTRA_PRESENT, false), i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1),
            i.getIntExtra(BatteryManager.EXTRA_SCALE, 0), i.getIntExtra(BatteryManager.EXTRA_STATUS, 0))
    }

    private fun installedBy(): String? {
        val pm = context.packageManager
        @Suppress("DEPRECATION")
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) pm.getInstallSourceInfo(context.packageName).installingPackageName
        else pm.getInstallerPackageName(context.packageName)
    }

    /** How the app's own process before this one ended. (The WebView's processes have their own entries and names.) */
    @androidx.annotation.RequiresApi(Build.VERSION_CODES.R)
    private fun lastExit(): Map<String, Any>? {
        val e = activities().getHistoricalProcessExitReasons(context.packageName, 0, 16).firstOrNull { it.processName == context.packageName } ?: return null
        return exit(e.reason, e.importance)?.let { mapOf("reason" to it, "at" to e.timestamp) }
    }

    /**
     * When device.changed goes: only to a page that has asked, only when something changed, at most one a second, and the
     * last state always gets through. Plain Kotlin, so the JVM tests drive it with a fake clock.
     */
    class Changes(private val now: () -> Long, private val after: (Long, () -> Unit) -> Unit, private val send: (Map<String, Any>) -> Unit) {
        /** What the page knows; null until it asks. */
        private var told: Map<String, Any>? = null
        private var last: Map<String, Any> = emptyMap()
        private var sentAt = -GAP_MS
        private var waiting = false

        /** The page has asked and was told this; null: a new page, which has not. */
        fun page(state: Map<String, Any>?) { told = state }

        fun saw(state: Map<String, Any>) {
            last = state
            if (waiting || told == null || told == state) return
            val left = sentAt + GAP_MS - now()
            if (left > 0) {
                waiting = true
                return after(left) { waiting = false; saw(last) }
            }
            sentAt = now()
            told = state
            send(state)
        }
    }

    companion object {
        private const val TAG = "BKShell"
        const val GAP_MS = 1_000L
        /** A longer launch is a process that Android started ahead of the player. */
        private const val LAUNCH_MAX_MS = 60_000L
        private val EMULATORS = setOf("ranchu", "goldfish")
        /** Of the process, so an activity that opens again in it tells of the same launch. -1: not known. */
        private var launchMs: Long? = null

        fun launch(started: Long, loaded: Long): Long = (loaded - started).takeIf { started > 0 && it in 0 until LAUNCH_MAX_MS } ?: -1

        /** Only what is known: no null and no empty text. */
        fun known(fields: Map<String, Any?>): Map<String, Any> =
            LinkedHashMap<String, Any>().also { out -> for ((k, v) in fields) if (v != null && v != "" && v != Build.UNKNOWN) out[k] = v }

        fun copy(v: GameVersions) = if (v.visiting != null) "kept" else if (v.running.downloaded) "downloaded" else "shipped"

        /** The same words as the other apps. */
        fun arch(abi: String?) = when (abi) { "arm64-v8a" -> "arm64"; "armeabi-v7a", "armeabi" -> "arm"; "x86_64" -> "x64"; else -> abi }

        /** [has]: whether the default network runs over a transport; null without a network. A VPN names what it runs over. */
        fun kind(has: ((Int) -> Boolean)?): String = when {
            has == null -> "none"
            has(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            has(NetworkCapabilities.TRANSPORT_ETHERNET) -> "wired"
            has(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            else -> "other"
        }

        /** Android's seven steps in the contract's four, by what each does to the player. */
        fun word(status: Int): String? = when (status) {
            PowerManager.THERMAL_STATUS_NONE -> "nominal"
            PowerManager.THERMAL_STATUS_LIGHT, PowerManager.THERMAL_STATUS_MODERATE -> "fair"
            PowerManager.THERMAL_STATUS_SEVERE -> "serious"
            PowerManager.THERMAL_STATUS_CRITICAL, PowerManager.THERMAL_STATUS_EMERGENCY, PowerManager.THERMAL_STATUS_SHUTDOWN -> "critical"
            else -> null
        }

        fun battery(present: Boolean, level: Int, scale: Int, status: Int): Map<String, Any?> =
            if (!present || level < 0 || scale <= 0) emptyMap() // a TV
            else mapOf("battery" to (level * 10.0 / scale).roundToInt() / 10.0,
                "charging" to (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL))

        /** Who installed the app, when BKShell.store does not say it already. */
        fun installer(by: String?, store: String) = by?.takeIf { !(store == "play" && it == "com.android.vending") }

        /**
         * Why the process before this one ended; null when Android's reason says nothing about the game. An app that nobody
         * is looking at is closed for its memory all the time, so that is a normal end.
         */
        fun exit(reason: Int, importance: Int): String? = when (reason) {
            ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> "crash"
            ApplicationExitInfo.REASON_ANR -> "anr"
            ApplicationExitInfo.REASON_LOW_MEMORY ->
                if (importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE) "memory" else "normal"
            ApplicationExitInfo.REASON_EXIT_SELF, ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_USER_STOPPED,
            ApplicationExitInfo.REASON_PERMISSION_CHANGE, ApplicationExitInfo.REASON_PACKAGE_UPDATED -> "normal"
            else -> null
        }
    }
}
