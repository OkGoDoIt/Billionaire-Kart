package com.okgodoit.billionairekart

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.View
import kotlin.math.roundToInt

/*
 * Device haptics by named effect (architecture 3.6.10 and section 6). The page decides what a moment feels like and
 * sends `haptic.play {fx, k, hard?}`; this file turns the name into the phone's own vibration: primitives
 * (VibrationEffect.Composition) where the vibrator supports every primitive the effect uses, else a waveform with
 * amplitudes where it has amplitude control, else plain on/off pulses. Menu moments use the view's own haptic
 * feedback constants. Usage MEDIA, so the system's media-vibration setting applies.
 *
 * The table and the gate are plain Kotlin (JVM tests); [Haptics] is the Android half.
 */

/** Vibration primitives, by name; the Android constant is looked up only where the effect is built. */
enum class Prim { CLICK, THUD, QUICK_RISE, SLOW_RISE, QUICK_FALL, TICK }

/** A menu moment, played through View.performHapticFeedback. */
enum class UiFeedback { CLOCK_TICK, CONFIRM, RELEASE }

/** One primitive [prim] at [scale] (0..1), starting [atMs] after the effect starts. */
data class Step(val prim: Prim, val scale: Float, val atMs: Int)

/**
 * One named effect as the table defines it.
 * - [steps]: the primitive version (6.2 "Android" column), when the vibrator supports all of them.
 * - [timings]/[amps]: the waveform for a vibrator with amplitude control and no primitives (each segment's length in
 *   ms and its amplitude 1..255, or 0 for a gap).
 * - [plain]: the on/off pattern for a vibrator without amplitude control (off, on, off, on… in ms).
 * - [tail]: played after the primitives (hit: the falling rumble), on a vibrator with amplitude control.
 * - [ui]: a menu moment; no vibrator call at all.
 * - [intensity] and [durationMs] feed the coalescing rule of 6.1.
 */
data class Effect(
    val fx: String,
    val k: Float,
    val intensity: Float,
    val durationMs: Int,
    val steps: List<Step> = emptyList(),
    val timings: List<Int> = emptyList(),
    val amps: List<Int> = emptyList(),
    val plain: List<Int> = emptyList(),
    val tail: Effect? = null,
    val tailAtMs: Int = 0,
    val ui: UiFeedback? = null,
) {
    fun describe(): String = buildString {
        append("$fx k=${"%.2f".format(k)}")
        if (ui != null) { append(" ui=$ui"); return@buildString }
        append(" prims=[").append(steps.joinToString { "${it.prim}@${it.atMs}:${"%.2f".format(it.scale)}" }).append("]")
        append(" wave=").append(timings.zip(amps).joinToString(",") { "${it.first}ms/${it.second}" })
        if (tail != null) append(" tail@$tailAtMs=").append(tail.timings.zip(tail.amps).joinToString(",") { "${it.first}ms/${it.second}" })
    }
}

/** The 6.2 table, Android column. Unknown names give null (ignored, 3.6.10). */
object EffectTable {
    private fun c(v: Float) = v.coerceIn(0f, 1f)
    private fun amp(v: Float) = v.roundToInt().coerceIn(1, 255)

    /** A single pulse of [ms] at amplitude [a]. */
    private fun one(fx: String, k: Float, intensity: Float, steps: List<Step>, ms: Int, a: Float) =
        Effect(fx, k, c(intensity), ms, steps, listOf(ms), listOf(amp(a)), listOf(0, ms))

    fun effect(fx: String, kIn: Double, hard: Boolean = false): Effect? {
        val k = c(if (kIn.isNaN()) 0f else kIn.toFloat())
        return when (fx) {
            "tap" -> one(fx, k, .5f, listOf(Step(Prim.TICK, .5f, 0)), 10, 80f)
            "count" -> one(fx, k, .4f, listOf(Step(Prim.CLICK, .4f, 0)), 20, 90f)
            "go" -> one(fx, k, 1f, listOf(Step(Prim.CLICK, 1f, 0), Step(Prim.QUICK_FALL, .6f, 0)), 60, 200f)
            "itemGet" -> Effect(fx, k, .6f, 85, listOf(Step(Prim.TICK, .6f, 0), Step(Prim.TICK, .6f, 70)),
                listOf(15, 55, 15), listOf(150, 0, 150), listOf(0, 15, 55, 15))
            "spark" -> one(fx, k, .3f + .4f * k, listOf(Step(Prim.TICK, c(.3f + .4f * k), 0)), 12, 60f + 100f * k)
            "turbo" -> { val ms = (60 + 60 * k).roundToInt()
                one(fx, k, .5f + .4f * k, listOf(Step(Prim.QUICK_RISE, c(.5f + .4f * k), 0)), ms, 200f) }
            "boost" -> one(fx, k, .6f, listOf(Step(Prim.SLOW_RISE, .6f, 0)), 120, 150f)
            "bump" -> one(fx, k, .3f + .5f * k, listOf(Step(Prim.CLICK, c(.3f + .5f * k), 0)), 25, 80f + 120f * k)
            "wall" -> one(fx, k, k, listOf(Step(if (hard) Prim.THUD else Prim.CLICK, k, 0)), 40, 100f + 150f * k)
            "land" -> one(fx, k, .4f + .6f * k, listOf(Step(Prim.THUD, c(.4f + .6f * k), 0)), 50, 120f + 130f * k)
            "hit" -> {
                // a full THUD (as iOS's full transient), then 300 ms falling away scaled by k (1 tumble or squash,
                // .7 spin, .4 zap)
                val fall = listOf(60, 60, 60, 60, 60)
                val fallAmps = listOf(230f, 180f, 130f, 80f, 40f).map { amp(it * k) }
                val tail = Effect("hit.tail", k, k, 300, timings = fall, amps = fallAmps, plain = listOf(0, 300))
                Effect(fx, k, 1f, 340, listOf(Step(Prim.THUD, 1f, 0)),
                    listOf(40) + fall, listOf(255) + fallAmps, listOf(0, 60), tail, 40)
            }
            "warning" -> {
                // two ticks 80 ms apart (20 on, 60 off, 20 on); the antitrust strike on this kart (k 1) has three
                val n = if (k >= 1f) 3 else 2
                val t = mutableListOf<Int>(); val a = mutableListOf<Int>(); val p = mutableListOf(0)
                repeat(n) { i -> if (i > 0) { t += 60; a += 0; p += 60 }; t += 20; a += 179; p += 20 }
                Effect(fx, k, .7f, 80 * (n - 1) + 20, List(n) { Step(Prim.TICK, .7f, 80 * it) }, t, a, p)
            }
            "finish" -> {
                // three clicks rising over 300 ms; k: 1 a win, .6 the podium or a time trial, .3 otherwise
                val s = .5f + .5f * k
                val scales = listOf(.4f * s, .6f * s, .9f * s)
                Effect(fx, k, scales.last(), 325, scales.mapIndexed { i, v -> Step(Prim.CLICK, v, 150 * i) },
                    listOf(25, 125, 25, 125, 25), listOf(amp(255 * scales[0]), 0, amp(255 * scales[1]), 0, amp(255 * scales[2])),
                    listOf(0, 25, 125, 25, 125, 25))
            }
            "uiMove" -> Effect(fx, k, .3f, 10, ui = UiFeedback.CLOCK_TICK)
            "uiConfirm" -> Effect(fx, k, .5f, 10, ui = UiFeedback.CONFIRM)
            "uiBack" -> Effect(fx, k, .4f, 10, ui = UiFeedback.RELEASE)
            else -> null
        }
    }

    val NAMES = listOf("tap", "count", "go", "itemGet", "spark", "turbo", "boost", "bump", "wall", "land", "hit",
        "warning", "finish", "uiMove", "uiConfirm", "uiBack")
}

/**
 * [e] played as primitives: each primitive's delay as VibrationEffect.Composition counts it (from the end of the one
 * before), when [tail] starts, and how long the whole effect really lasts. [durations] are the vibrator's own
 * primitive lengths in ms (API 31+); a primitive missing from it counts as 0 ms.
 */
data class PrimPlan(val delays: List<Int>, val tailAtMs: Int, val lengthMs: Int) {
    companion object {
        fun of(e: Effect, durations: Map<Prim, Int>): PrimPlan {
            var end = 0
            val delays = e.steps.map { s ->
                val delay = (s.atMs - end).coerceAtLeast(0)
                end += delay + (durations[s.prim] ?: 0)
                delay
            }
            val tail = e.tail
            val tailAt = if (tail != null) maxOf(e.tailAtMs, end) else end
            val length = if (tail != null) tailAt + tail.durationMs else end
            return PrimPlan(delays, tailAt, maxOf(e.durationMs, length))
        }
    }
}

/** At most [max] in any [windowMs] (3.4: 30 a second; the excess is dropped). */
class RateLimit(private val max: Int = 30, private val windowMs: Long = 1000) {
    private val ring = LongArray(max) { Long.MIN_VALUE / 2 }
    private var i = 0
    fun take(now: Long): Boolean {
        if (now - ring[i] < windowMs) return false
        ring[i] = now
        i = (i + 1) % max
        return true
    }
}

/**
 * The shell's rules of 6.1: while a stronger effect is playing, a weaker one arriving within its duration is dropped
 * (an equal or stronger one replaces it); and no more than 30 effects a second.
 */
class HapticGate(private val limit: RateLimit = RateLimit()) {
    private var until = Long.MIN_VALUE
    private var playing = 0f
    var lastDrop: String? = null
        private set

    /** [lengthMs]: how long [e] really plays on this vibrator (primitives can run longer than the table's figure). */
    fun admit(now: Long, e: Effect, lengthMs: Int = e.durationMs): Boolean {
        if (now < until && e.intensity < playing) { lastDrop = "weaker than the effect playing"; return false }
        if (!limit.take(now)) { lastDrop = "over 30 a second"; return false }
        until = now + lengthMs
        playing = e.intensity
        return true
    }

    fun reset() { until = Long.MIN_VALUE; playing = 0f }
}

/** The Android half: plays [Effect]s on the device's vibrator. */
class Haptics(context: Context, private val debugLog: Boolean) {
    private val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= 31) {
        context.getSystemService(VibratorManager::class.java)?.defaultVibrator
    } else {
        @Suppress("DEPRECATION") context.getSystemService(Vibrator::class.java)
    }

    /** The `haptics` capability: only when the device has a vibrator (3.6.10). */
    val available: Boolean = vibrator?.hasVibrator() == true
    private val amplitude = available && vibrator!!.hasAmplitudeControl()
    private val main = Handler(Looper.getMainLooper())
    private val gate = HapticGate()
    private val tails = ArrayList<Runnable>()
    private val primSupport = HashMap<Prim, Boolean>()
    private val primDuration = HashMap<Prim, Int>()

    init {
        if (available && Build.VERSION.SDK_INT >= 30) {
            for (p in Prim.entries) {
                val id = primId(p)
                primSupport[p] = id != null && vibrator!!.areAllPrimitivesSupported(id)
                if (id != null && Build.VERSION.SDK_INT >= 31) primDuration[p] = vibrator!!.getPrimitiveDurations(id)[0]
            }
        }
        Log.i(TAG, "vibrator: present=$available amplitude=$amplitude primitives=" +
            primSupport.filterValues { it }.keys.joinToString(",").ifEmpty { "none" })
    }

    /** `haptic.play`. [view] plays the menu moments. */
    fun play(fx: String, k: Double, hard: Boolean, view: View?) {
        if (!available) return
        val e = EffectTable.effect(fx, k, hard) ?: return
        val plan = if (usePrimitives(e)) PrimPlan.of(e, primDuration) else null
        if (!gate.admit(SystemClock.elapsedRealtime(), e, plan?.lengthMs ?: e.durationMs)) {
            if (debugLog) Log.d(TAG, "drop $fx k=${"%.2f".format(k)}: ${gate.lastDrop}")
            return
        }
        cancelTails()
        val how = try { render(e, plan, view) } catch (ex: Exception) { "failed: ${ex.javaClass.simpleName} ${ex.message}" }
        if (debugLog) Log.i(TAG, "play ${e.describe()} -> $how")
    }

    /** `haptic.stop`, pause, a new page, and the app leaving the screen ([why], for the debug log). */
    fun stop(why: String) {
        cancelTails()
        gate.reset()
        if (!available) return
        vibrator!!.cancel()
        if (debugLog) Log.i(TAG, "stop ($why)")
    }

    /**
     * Primitives when the vibrator has every one the effect uses. Spacing primitives in time needs their lengths, which
     * only API 31+ reports; on API 30 an effect with timed steps (itemGet, warning, finish) plays its waveform instead.
     */
    private fun usePrimitives(e: Effect): Boolean =
        Build.VERSION.SDK_INT >= 30 && e.ui == null && e.steps.isNotEmpty() && e.steps.all { primSupport[it.prim] == true } &&
            (e.steps.all { it.atMs == 0 } || e.steps.all { primDuration.containsKey(it.prim) })

    @SuppressLint("WrongConstant")
    private fun render(e: Effect, plan: PrimPlan?, view: View?): String {
        val v = vibrator!!
        e.ui?.let { ui ->
            val c = when (ui) {
                UiFeedback.CLOCK_TICK -> HapticFeedbackConstants.CLOCK_TICK
                UiFeedback.CONFIRM -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
                UiFeedback.RELEASE -> HapticFeedbackConstants.CONTEXT_CLICK   // a tick. REJECT is Android's double click for something that failed
            }
            val done = view?.performHapticFeedback(c) == true
            return "view feedback $ui ${if (done) "played" else "not played (system touch feedback off?)"}"
        }
        if (plan != null && Build.VERSION.SDK_INT >= 30) {
            val comp = VibrationEffect.startComposition()
            e.steps.forEachIndexed { i, s -> comp.addPrimitive(primId(s.prim)!!, s.scale.coerceIn(0f, 1f), plan.delays[i]) }
            vibrate(v, comp.compose())
            val tail = e.tail
            if (tail != null && amplitude) {
                val r = Runnable { vibrate(v, wave(tail)) }
                tails += r
                main.postDelayed(r, plan.tailAtMs.toLong())
            }
            return "primitives" + (if (tail != null && amplitude) " + tail at ${plan.tailAtMs} ms" else "") + ", ${plan.lengthMs} ms"
        }
        if (amplitude) {
            vibrate(v, wave(e))
            return "waveform"
        }
        vibrate(v, VibrationEffect.createWaveform(e.plain.map { it.toLong() }.toLongArray(), -1))
        return "on/off pattern"
    }

    private fun wave(e: Effect): VibrationEffect =
        if (e.timings.size == 1) VibrationEffect.createOneShot(e.timings[0].toLong(), e.amps[0])
        else VibrationEffect.createWaveform(e.timings.map { it.toLong() }.toLongArray(), e.amps.toIntArray(), -1)

    private fun vibrate(v: Vibrator, effect: VibrationEffect) {
        if (Build.VERSION.SDK_INT >= 33) v.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_MEDIA))
        else @Suppress("DEPRECATION") v.vibrate(effect, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build())
    }

    private fun cancelTails() {
        for (r in tails) main.removeCallbacks(r)
        tails.clear()
    }

    companion object {
        private const val TAG = "BKHaptics"

        fun primId(p: Prim): Int? = when {
            Build.VERSION.SDK_INT < 30 -> null
            else -> when (p) {
                Prim.CLICK -> VibrationEffect.Composition.PRIMITIVE_CLICK
                Prim.QUICK_RISE -> VibrationEffect.Composition.PRIMITIVE_QUICK_RISE
                Prim.SLOW_RISE -> VibrationEffect.Composition.PRIMITIVE_SLOW_RISE
                Prim.QUICK_FALL -> VibrationEffect.Composition.PRIMITIVE_QUICK_FALL
                Prim.TICK -> VibrationEffect.Composition.PRIMITIVE_TICK
                Prim.THUD -> if (Build.VERSION.SDK_INT >= 31) VibrationEffect.Composition.PRIMITIVE_THUD else null
            }
        }
    }
}
