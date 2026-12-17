package com.okgodoit.billionairekart

import android.app.GameManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.PowerManager
import android.util.Log
import org.json.JSONObject

/**
 * What the player and the phone say about power: the mode in the phone's game panel (Standard, Performance, or Battery),
 * Battery Saver, and heat. res/xml/game_mode_config.xml claims both modes, and with that the system leaves the saving to
 * the game. The page hears `app.gameMode` and `device.power` after its hello and at every change, and draws less for them
 * (src/platform/power.js); [RaceMode] asks for fewer frames.
 */
class Power(private val context: Context, private val send: (String, JSONObject) -> Unit, private val changed: () -> Unit) {
    private val power = context.getSystemService(PowerManager::class.java)
    private val games: Any? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) context.getSystemService(GameManager::class.java) else null
    private var watching = false

    var mode = "standard"
        private set
    var lowPower = false
        private set
    var thermal = "nominal"
        private set

    val hasModes get() = games != null
    val thrifty get() = thrifty(mode, lowPower, thermal)
    val hot get() = hot(thermal)

    private val saver = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = look() }
    /** A PowerManager.OnThermalStatusChangedListener, which Android 8 and 9 do not know. */
    private var heat: Any? = null

    fun start() {
        if (watching) return
        watching = true
        try {
            context.registerReceiver(saver, IntentFilter(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED))
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                heat = PowerManager.OnThermalStatusChangedListener { look() }.also { power?.addThermalStatusListener(context.mainExecutor, it) }
        } catch (e: Exception) { Log.w(TAG, "power: ${e.message}") }
        look(tell = false)
    }

    /** The panel can be opened over the game and has no event of its own: asked each time the game is back in front. */
    fun resumed() { if (watching) look() }

    /** A page has said hello: it hears how things stand. */
    fun tell() {
        if (hasModes) send("app.gameMode", JSONObject().put("mode", mode))
        send("device.power", JSONObject().put("thermal", thermal).put("lowPower", lowPower))
    }

    private fun look(tell: Boolean = true) {
        val was = Triple(mode, lowPower, thermal)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) (games as? GameManager)?.let { mode = word(it.gameMode) }
        lowPower = power?.isPowerSaveMode == true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) thermal = power?.let { DeviceInfo.word(it.currentThermalStatus) } ?: "nominal"
        if (was == Triple(mode, lowPower, thermal)) return
        Log.i(TAG, "power: mode $mode, Battery Saver $lowPower, heat $thermal")
        if (tell) tell()
        changed()
    }

    fun close() {
        if (!watching) return
        watching = false
        try { context.unregisterReceiver(saver) } catch (_: Exception) {}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) (heat as? PowerManager.OnThermalStatusChangedListener)?.let { power?.removeThermalStatusListener(it) }
    }

    companion object {
        private const val TAG = "BKShell"
        fun hot(thermal: String) = thermal == "serious" || thermal == "critical"
        /** The same rule as src/platform/power.js. */
        fun thrifty(mode: String, lowPower: Boolean, thermal: String) = mode == "battery" || lowPower || hot(thermal)
        fun word(mode: Int) = when (mode) { GameManager.GAME_MODE_PERFORMANCE -> "performance"; GameManager.GAME_MODE_BATTERY -> "battery"; else -> "standard" }
    }
}
