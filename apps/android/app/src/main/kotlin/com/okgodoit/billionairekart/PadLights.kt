package com.okgodoit.billionairekart

import android.hardware.lights.Light
import android.hardware.lights.LightState
import android.hardware.lights.LightsManager
import android.hardware.lights.LightsRequest
import android.os.Build
import android.util.Log
import android.view.InputDevice
import androidx.annotation.RequiresApi

/**
 * `pad.light {slot, player, color}` (Android 12): the little player lamps on a controller, and the color of its light bar,
 * so that everyone on the sofa sees which controller is whose. Null for either leaves it to the controller, and so does
 * the game's end: the lights belong to a session, and closing that gives them back.
 */
@RequiresApi(Build.VERSION_CODES.S)
class PadLights {
    private val sessions = HashMap<Int, LightsManager.LightsSession>()

    fun set(device: InputDevice, player: Int?, color: Int?) {
        val manager = device.lightsManager
        val states = manager.lights.mapNotNull { light ->
            when {
                player != null && light.type == Light.LIGHT_TYPE_PLAYER_ID -> light to LightState.Builder().setPlayerId(player).build()
                color != null && light.type != Light.LIGHT_TYPE_PLAYER_ID && light.hasRgbControl() -> light to LightState.Builder().setColor(color).build()
                else -> null
            }
        }
        if (states.isEmpty()) return forget(device.id)
        val request = LightsRequest.Builder().apply { for ((light, state) in states) addLight(light, state) }.build()
        sessions.getOrPut(device.id) { manager.openSession() }.requestLights(request)
    }

    fun forget(id: Int) { sessions.remove(id)?.let { try { it.close() } catch (e: Exception) { Log.i("BKPads", "lights: ${e.message}") } } }
    fun close() { for (id in sessions.keys.toList()) forget(id) }

    companion object {
        private val COLOR = Regex("#[0-9a-fA-F]{6}")
        /** `#rrggbb` as an opaque color; null for anything else. */
        fun color(v: Any?): Int? = (v as? String)?.takeIf { COLOR.matches(it) }?.let { (0xff000000 or it.drop(1).toLong(16)).toInt() }
    }
}
