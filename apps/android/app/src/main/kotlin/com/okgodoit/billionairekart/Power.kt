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
class Power(private val context: Context, send: (String, JSONObject) -> Unit, changed: () -> Unit) {
    private val power = context.getSystemService(PowerManager::class.java)
    private val games: Any? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) context.getSystemService(GameManager::class.java) else null
    private var watching = false

    val hasModes get() = games != null
    private val state = State(hasModes, send, changed)
    val thrifty get() = state.thrifty
    fun tell() = state.tell()
    fun current(form: String) = state.current(form)

    private val saver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            if (watching) state.update(saver = read { power?.isPowerSaveMode })
        }
    }
    /** A PowerManager.OnThermalStatusChangedListener, which Android 8 and 9 do not know. */
    private var heat: Any? = null

    fun start() {
        if (watching) return
        watching = true
        try {
            context.registerReceiver(saver, IntentFilter(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED))
        } catch (_: RuntimeException) { Log.w(TAG, "power: no saver broadcasts") }
        // One uncooperative sensor must not prevent the other from updating a running race.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) try {
            heat = PowerManager.OnThermalStatusChangedListener { level ->
                if (watching) state.update(status = level)
            }.also { power?.addThermalStatusListener(context.mainExecutor, it) }
        } catch (_: RuntimeException) { Log.w(TAG, "power: no thermal callbacks") }
        look(tell = false)
    }

    /** The panel can be opened over the game and has no event of its own: asked each time the game is back in front. */
    fun resumed() { if (watching) look() }

    private fun look(tell: Boolean = true) {
        state.update(
            game = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) read { (games as? GameManager)?.gameMode } else null,
            saver = read { power?.isPowerSaveMode },
            status = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) read { power?.currentThermalStatus } else null,
            tell = tell,
        )
    }

    private inline fun <T> read(sensor: () -> T?): T? = try { sensor() } catch (_: RuntimeException) { null }

    /** Callbacks are independent. A missing reading or a change to one source must not clear another. */
    internal class State(private val hasModes: Boolean, private val send: (String, JSONObject) -> Unit, private val changed: () -> Unit) {
        private var mode = "standard"
        private var lowPower = false
        private var thermal = "nominal"
        val thrifty get() = Power.thrifty(mode, lowPower, thermal)

        private fun power() = JSONObject().put("thermal", thermal).put("lowPower", lowPower)
        fun current(form: String) = power().put("mode", mode).put("form", form)

        fun tell() {
            if (hasModes) send("app.gameMode", JSONObject().put("mode", mode))
            send("device.power", power())
        }

        fun update(game: Int? = null, saver: Boolean? = null, status: Int? = null, tell: Boolean = true) {
            val was = Triple(mode, lowPower, thermal)
            if (game != null) mode = word(game)
            if (saver != null) lowPower = saver
            if (status != null) thermal = DeviceInfo.word(status) ?: thermal
            if (was == Triple(mode, lowPower, thermal)) return
            Log.i(TAG, "power: mode $mode, Battery Saver $lowPower, heat $thermal")
            if (tell) tell()
            changed()
        }
    }

    fun close() {
        if (!watching) return
        watching = false
        try { context.unregisterReceiver(saver) } catch (_: Exception) {}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) try {
            (heat as? PowerManager.OnThermalStatusChangedListener)?.let { power?.removeThermalStatusListener(it) }
        } catch (_: RuntimeException) {}
    }

    companion object {
        private const val TAG = "BKShell"
        fun hot(thermal: String) = thermal == "serious" || thermal == "critical"
        /** The same rule as src/platform/power.js. */
        fun thrifty(mode: String, lowPower: Boolean, thermal: String) = mode == "battery" || lowPower || hot(thermal)
        fun word(mode: Int) = when (mode) { GameManager.GAME_MODE_PERFORMANCE -> "performance"; GameManager.GAME_MODE_BATTERY -> "battery"; else -> "standard" }
    }
}
