package com.okgodoit.billionairekart

import android.content.Context
import android.hardware.BatteryState
import android.hardware.input.InputManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.CombinedVibration
import android.os.VibrationEffect
import android.os.Vibrator
import android.util.Log
import android.view.InputDevice
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

/*
 * Controllers (architecture 3.6.11): the slot table the page matches its Gamepad objects against (`pads.changed`), and
 * rumble through each controller's own vibrators (`pad.rumble`, `pad.stop`). The page still reads buttons and sticks
 * through the WebView's Gamepad API; only rumble comes here.
 *
 * Slots follow Chromium's own numbering for Gamepad.index on Android: a device counts when its sources include
 * SOURCE_JOYSTICK, and takes the lowest free slot of four, in connection order. The page matches by name as well, so a
 * difference in order costs a pad its rumble, never sends it to the wrong pad (3.6.11).
 */

/** The slot table, plain Kotlin: device ids in four slots, lowest free slot first. */
class PadSlots(private val size: Int = 4) {
    private val ids = arrayOfNulls<Int>(size)

    /** The slot [deviceId] has, taking the lowest free one if it has none; -1 when all four are taken. */
    fun add(deviceId: Int): Int {
        slotOf(deviceId).let { if (it >= 0) return it }
        val free = ids.indexOfFirst { it == null }
        if (free >= 0) ids[free] = deviceId
        return free
    }

    /** Frees the slot of [deviceId]; returns it, or -1 if it had none. */
    fun remove(deviceId: Int): Int {
        val s = slotOf(deviceId)
        if (s >= 0) ids[s] = null
        return s
    }

    fun slotOf(deviceId: Int): Int = ids.indexOf(deviceId)
    fun deviceAt(slot: Int): Int? = ids.getOrNull(slot)
    /** (slot, device id) for every taken slot, in slot order. */
    fun taken(): List<Pair<Int, Int>> = ids.withIndex().mapNotNull { (i, id) -> id?.let { i to it } }
    fun clear() = ids.fill(null)
}

/** One row of `pads.changed`. */
data class PadInfo(val slot: Int, val name: String, val vendor: String?, val product: String?, val rumble: Boolean, val family: String) {
    fun toJson(lowBattery: Boolean = false): JSONObject = JSONObject().put("slot", slot).put("name", name)
        .put("vendor", vendor ?: JSONObject.NULL).put("product", product ?: JSONObject.NULL)
        .put("rumble", rumble).put("family", family).apply { if (lowBattery) put("lowBattery", true) }

    companion object {
        /** Android supplies a fraction, or NaN when the controller can't tell. A plugged-in pad needs no warning. */
        fun lowBattery(present: Boolean, status: Int, capacity: Float): Boolean =
            present && status == BatteryState.STATUS_DISCHARGING && capacity in 0f..0.15f

        /** USB vendor id as four lower-case hex digits, or null when the device reports none. */
        fun hex4(id: Int): String? = if (id in 1..0xffff) "%04x".format(id) else null

        /** Microsoft, Sony, Nintendo; everything else is 'other'. */
        fun family(vendorId: Int): String = when (vendorId) {
            0x045e -> "xb"
            0x054c -> "ps"
            0x057e -> "nin"
            else -> "other"
        }

        fun of(slot: Int, name: String?, vendorId: Int, productId: Int, rumble: Boolean) =
            PadInfo(slot, (name ?: "").take(120), hex4(vendorId), hex4(productId), rumble, family(vendorId))
    }
}

/** How strong a motor runs: 0 is off, else an amplitude of 1..255. */
fun motorAmp(v: Double): Int = if (v.isNaN() || v <= 0.0) 0 else (v.coerceAtMost(1.0) * 255).roundToInt().coerceIn(1, 255)

/** The Android half: watches input devices, keeps the slot table, and runs each controller's motors. */
class Pads(context: Context, private val debugLog: Boolean, private val changed: (JSONObject) -> Unit) : InputManager.InputDeviceListener {
    private val input = context.getSystemService(InputManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val slots = PadSlots()
    private val limit = RateLimit()
    private var started = false
    private var visible = false
    private var low = emptySet<Int>()
    private val poll = Runnable { refreshBatteries() }
    /** A [PadLights], which needs Android 12. */
    private val lights: Any? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PadLights() else null
    val hasLights get() = lights != null

    fun start() {
        if (started || input == null) return
        started = true
        input.registerInputDeviceListener(this, main)
        for (id in input.inputDeviceIds) if (isPad(input.getInputDevice(id))) slots.add(id)
        log { "controllers at start: ${table()}" }
    }

    fun close() {
        if (!started) return
        visible(false)
        stopAll("closing")
        lightsOff()
        input?.unregisterInputDeviceListener(this)
        started = false
        slots.clear()
    }

    /** A controller is connected. */
    val connected: Boolean get() = slots.taken().isNotEmpty()

    /** A connected controller can rumble right now. */
    fun anyRumble(): Boolean = slots.taken().any { (_, id) -> canRumble(input?.getInputDevice(id)) }

    /** The `pads.changed` data. */
    fun table(): JSONObject {
        val list = JSONArray()
        for ((slot, id) in slots.taken()) {
            val d = input?.getInputDevice(id) ?: continue
            list.put(PadInfo.of(slot, d.name, d.vendorId, d.productId, canRumble(d)).toJson(id in low))
        }
        return JSONObject().put("pads", list)
    }

    /** Battery changes need not produce an input-device event. Only look while a controller and the player are here. */
    fun visible(on: Boolean) {
        visible = on
        refreshBatteries()
    }

    private fun refreshBatteries(devicesChanged: Boolean = false) {
        main.removeCallbacks(poll)
        val before = low
        if (visible && connected && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            low = slots.taken().mapNotNull { (_, id) ->
                try {
                    val state = input?.getInputDevice(id)?.batteryState ?: return@mapNotNull null
                    id.takeIf { PadInfo.lowBattery(state.isPresent, state.status, state.capacity) }
                } catch (_: RuntimeException) { null } // disconnected, or the driver cannot report
            }.toSet()
            main.postDelayed(poll, 60_000)
        } else if (devicesChanged) low = emptySet()
        // Never send the percentage or the device id to the page.
        if (devicesChanged || before != low) changed(table())
    }

    /** `pad.rumble {slot, strong, weak, ms}`: ms 0 stops that pad. */
    fun rumble(slot: Int, strong: Double, weak: Double, ms: Long) {
        val id = slots.deviceAt(slot) ?: return log { "rumble slot $slot: no controller there" }
        if (ms <= 0) return stop(slot)
        if (!limit.take(SystemClock.elapsedRealtime())) return log { "rumble slot $slot dropped: over 30 a second" }
        val d = input?.getInputDevice(id) ?: return
        val s = motorAmp(strong)
        val w = motorAmp(weak)
        val how = try { run(d, s, w, ms) } catch (e: Exception) { "failed: ${e.javaClass.simpleName} ${e.message}" }
        log { "rumble slot $slot (${d.name}) strong ${"%.2f".format(strong)} weak ${"%.2f".format(weak)} ms $ms -> $how" }
    }

    /** `pad.stop {slot}`. */
    fun stop(slot: Int) {
        val id = slots.deviceAt(slot) ?: return
        cancel(input?.getInputDevice(id))
        log { "stop slot $slot" }
    }

    /** `pad.stop {}`, pause, a new page, and leaving the screen ([why], for the debug log). */
    fun stopAll(why: String) {
        val taken = slots.taken()
        for ((_, id) in taken) cancel(input?.getInputDevice(id))
        if (taken.isNotEmpty()) log { "stop all ($why)" }
    }

    /** `pad.light {slot, player, color}`: [player] 1 to 4 or null, [color] an opaque color or null. */
    fun light(slot: Int, player: Int?, color: Int?) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val d = slots.deviceAt(slot)?.let { input?.getInputDevice(it) } ?: return
        try { (lights as PadLights).set(d, player, color) } catch (e: Exception) { log { "light slot $slot: ${e.message}" } }
        log { "light slot $slot (${d.name}) player $player color ${color?.let { "#%06x".format(it and 0xffffff) }}" }
    }

    /** A new page starts with the lights as the controllers have them. */
    fun lightsOff() { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) (lights as PadLights).close() }

    override fun onInputDeviceAdded(deviceId: Int) {
        val d = input?.getInputDevice(deviceId)
        if (!isPad(d)) return
        val slot = slots.add(deviceId)
        log { "controller connected: ${d?.name} -> slot $slot" }
        if (slot >= 0) refreshBatteries(devicesChanged = true)
    }

    override fun onInputDeviceRemoved(deviceId: Int) {
        val slot = slots.remove(deviceId)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) (lights as PadLights).forget(deviceId)
        if (slot < 0) return
        log { "controller gone from slot $slot" } // its motors went with it; nothing left to stop
        refreshBatteries(devicesChanged = true)
    }

    override fun onInputDeviceChanged(deviceId: Int) {
        val d = input?.getInputDevice(deviceId)
        val had = slots.slotOf(deviceId) >= 0
        val pad = isPad(d)
        if (pad && !had) onInputDeviceAdded(deviceId)
        else if (!pad && had) onInputDeviceRemoved(deviceId)
        else if (pad) refreshBatteries(devicesChanged = true)
    }

    private fun run(d: InputDevice, strong: Int, weak: Int, ms: Long): String {
        if (strong == 0 && weak == 0) { cancel(d); return "both motors off: stopped" }
        if (Build.VERSION.SDK_INT >= 31) {
            val vm = d.vibratorManager
            val ids = vm.vibratorIds.sorted()
            if (ids.isEmpty()) return "no motors"
            if (ids.size == 1) {
                // one motor: it carries the stronger of the two
                val a = maxOf(strong, weak)
                vm.vibrate(CombinedVibration.createParallel(oneShot(vm.getVibrator(ids[0]), ms, a)))
                return "one motor ${ids[0]} amp $a"
            }
            val c = CombinedVibration.startParallel()
            if (strong > 0) c.addVibrator(ids[0], oneShot(vm.getVibrator(ids[0]), ms, strong))
            if (weak > 0) c.addVibrator(ids[1], oneShot(vm.getVibrator(ids[1]), ms, weak))
            if (strong == 0 || weak == 0) vm.cancel() // the silent motor must not keep an older pulse going
            vm.vibrate(c.combine())
            return "motors ${ids[0]} (strong) amp $strong, ${ids[1]} (weak) amp $weak"
        }
        @Suppress("DEPRECATION") val v = d.vibrator
        if (!v.hasVibrator()) return "no motors"
        val a = maxOf(strong, weak)
        v.vibrate(oneShot(v, ms, a))
        return "one motor amp $a"
    }

    private fun oneShot(v: Vibrator, ms: Long, amp: Int): VibrationEffect =
        VibrationEffect.createOneShot(ms.coerceIn(1, 5000), if (v.hasAmplitudeControl()) amp else VibrationEffect.DEFAULT_AMPLITUDE)

    private fun cancel(d: InputDevice?) {
        if (d == null) return
        try {
            if (Build.VERSION.SDK_INT >= 31) d.vibratorManager.cancel() else @Suppress("DEPRECATION") d.vibrator.cancel()
        } catch (e: Exception) { /* the controller just went away */ }
    }

    /** The message is built only when it is logged (debug builds): rumble runs up to 30 times a second in a race. */
    private inline fun log(message: () -> String) { if (debugLog) Log.i(TAG, message()) }

    companion object {
        private const val TAG = "BKPads"

        /** Chromium's rule for a Gamepad on Android: the device's sources include SOURCE_JOYSTICK. */
        fun isPad(d: InputDevice?): Boolean =
            d != null && !d.isVirtual && (d.sources and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK

        fun canRumble(d: InputDevice?): Boolean {
            if (d == null) return false
            return try {
                if (Build.VERSION.SDK_INT >= 31) d.vibratorManager.vibratorIds.isNotEmpty()
                else @Suppress("DEPRECATION") d.vibrator.hasVibrator()
            } catch (e: Exception) { false }
        }
    }
}
