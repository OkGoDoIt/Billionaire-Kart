package com.okgodoit.billionairekart

import android.app.Activity
import android.content.Context
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.view.View
import kotlin.math.abs

/**
 * What a race asks of the phone (and of nothing else: menus run as the system likes).
 * - Frames: Android 15 holds a game to 60 a second unless it asks for more, so a race asks for the screen's fastest rate.
 *   Saving power ([Power.thrifty]) asks for 60, and so does a page that cannot come near the fast rate
 *   (`screen.frameRate`), because an even 60 looks better than an uneven 80.
 * - Wi-Fi: the radio's low-latency mode while other players, or phones as controllers for a TV, are on the other end.
 * - Heat: the system's sustained mode while the phone is already hot or saves power: steady clocks, no throttling.
 * A pause menu is part of the race: things are put back [REST_MS] after the last race screen, so nothing flickers.
 */
class RaceMode(private val activity: Activity, private val power: Power, private val view: () -> View?) {
    private val main = Handler(Looper.getMainLooper())
    private val wifi: WifiManager.WifiLock? = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) null else try {
        (activity.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)
            ?.createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "BillionaireKart:race")?.apply { setReferenceCounted(false) }
    } catch (e: Exception) { null }
    private val sustains = activity.getSystemService(PowerManager::class.java)?.isSustainedPerformanceModeSupported == true
    private var racing = false
    private var network = false
    private var sustained = false
    private var asked = 0f
    /** The page could not keep up with the fast rate: 60 from here on, until the app is started again. */
    private var capped = false

    /** The screen the page is on (`app.state`). [network]: what is on the other end of the network matters now. */
    fun screen(name: String?, network: Boolean) {
        main.removeCallbacks(rest)
        if (name == "race") {
            racing = true
            this.network = network
            apply()
        } else if (racing) main.postDelayed(rest, REST_MS)
    }

    /** `screen.frameRate {hz}`: the most the page can keep up with; 0: whatever the screen can. */
    fun cap(hz: Double) {
        capped = hz > 0 && hz < 90
        Log.i(TAG, "race: the page asks for ${if (capped) "60" else "all"} frames")
        apply()
    }

    private val rest = Runnable { stop() }

    /** The race is over, or the app is leaving the screen. */
    fun stop() {
        main.removeCallbacks(rest)
        racing = false
        apply()
    }

    fun apply() {
        val display = view()?.display
        val modes = display?.supportedModes?.filter { it.physicalWidth == display.mode.physicalWidth && it.physicalHeight == display.mode.physicalHeight }?.map { it.refreshRate } ?: emptyList()
        val rate = if (racing) rate(modes, power.thrifty || capped) else 0f
        if (rate != asked) {
            asked = rate
            activity.window.attributes = activity.window.attributes.apply { preferredRefreshRate = rate }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM)
                view()?.requestedFrameRate = if (rate > 0f) rate else View.REQUESTED_FRAME_RATE_CATEGORY_DEFAULT
            Log.i(TAG, "race: ${if (rate > 0f) "$rate Hz" else "the system's own rate"} (the screen has ${modes.joinToString()})")
        }
        val lock = racing && network
        if (wifi != null && wifi.isHeld != lock) try {
            if (lock) wifi.acquire() else wifi.release()
            Log.i(TAG, "race: low-latency Wi-Fi ${if (lock) "on" else "off"}")
        } catch (e: Exception) { Log.w(TAG, "race: no low-latency Wi-Fi: ${e.message}") }
        val steady = sustains && racing && power.thrifty
        if (steady != sustained) {
            sustained = steady
            activity.window.setSustainedPerformanceMode(steady)
        }
    }

    /** A new WebView has no vote yet. */
    fun newView() { asked = 0f; apply() }

    companion object {
        private const val TAG = "BKShell"
        const val REST_MS = 8_000L

        /** The rate to ask for, of those the screen has at its size; 0 where there is nothing to choose. */
        fun rate(modes: List<Float>, slow: Boolean): Float {
            val top = modes.maxOrNull() ?: return 0f
            if (top < 61f) return 0f
            return if (slow) modes.minBy { abs(it - 60f) }.takeIf { it < 75f } ?: 0f else top
        }
    }
}
