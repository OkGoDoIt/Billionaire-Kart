package com.okgodoit.billionairekart

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The effect table of 6.2 (Android column) and the shell's coalescing and rate rules of 6.1 and 3.4. */
class HapticsTest {
    private fun e(fx: String, k: Double = 1.0, hard: Boolean = false) = EffectTable.effect(fx, k, hard)!!
    private fun near(expected: Float, actual: Float) = assertEquals(expected, actual, 0.001f)

    @Test fun everyNameHasAnEffectAndUnknownNamesAreIgnored() {
        for (fx in EffectTable.NAMES) {
            val x = EffectTable.effect(fx, 0.5)
            assertNotNull(fx, x)
            x!!
            if (x.ui == null) {
                // every vibrator gets something: primitives, a waveform with amplitudes, and a plain on/off pattern
                assertTrue(fx, x.steps.isNotEmpty())
                assertEquals(fx, x.timings.size, x.amps.size)
                assertTrue(fx, x.amps.all { it in 0..255 } && x.amps.any { it > 0 })
                assertTrue(fx, x.plain.size >= 2 && x.plain[0] == 0)
                assertTrue(fx, x.steps.all { it.scale in 0f..1f })
            }
            assertTrue(fx, x.durationMs > 0)
        }
        assertNull(EffectTable.effect("fireworks", 1.0))
        assertNull(EffectTable.effect("", 1.0))
    }

    @Test fun theRowsOfTheTable() {
        e("tap", 0.5).let { assertEquals(listOf(Step(Prim.TICK, .5f, 0)), it.steps); assertEquals(listOf(10), it.timings); assertEquals(listOf(80), it.amps) }
        e("count", 0.4).let { assertEquals(listOf(Step(Prim.CLICK, .4f, 0)), it.steps); assertEquals(listOf(20), it.timings); assertEquals(listOf(90), it.amps) }
        e("go").let { assertEquals(listOf(Step(Prim.CLICK, 1f, 0), Step(Prim.QUICK_FALL, .6f, 0)), it.steps); assertEquals(listOf(60), it.timings); assertEquals(listOf(200), it.amps) }
        e("itemGet", 0.6).let { assertEquals(listOf(Step(Prim.TICK, .6f, 0), Step(Prim.TICK, .6f, 70)), it.steps); assertEquals(listOf(15, 55, 15), it.timings) }
        e("spark", 1.0 / 3).let { near(.3f + .4f / 3, it.steps[0].scale); assertEquals(Prim.TICK, it.steps[0].prim); assertEquals(listOf(12), it.timings); assertEquals(93, it.amps[0]) }
        e("turbo", 1.0).let { near(.9f, it.steps[0].scale); assertEquals(Prim.QUICK_RISE, it.steps[0].prim); assertEquals(listOf(120), it.timings); assertEquals(200, it.amps[0]) }
        e("turbo", 1.0 / 3).let { assertEquals(listOf(80), it.timings) }
        e("boost", 0.6).let { assertEquals(listOf(Step(Prim.SLOW_RISE, .6f, 0)), it.steps); assertEquals(listOf(120), it.timings); assertEquals(150, it.amps[0]) }
        e("bump", 0.5).let { near(.55f, it.steps[0].scale); assertEquals(Prim.CLICK, it.steps[0].prim); assertEquals(listOf(25), it.timings); assertEquals(140, it.amps[0]) }
        e("wall", 0.5).let { assertEquals(Step(Prim.CLICK, .5f, 0), it.steps[0]); assertEquals(listOf(40), it.timings); assertEquals(175, it.amps[0]) }
        e("wall", 0.5, hard = true).let { assertEquals(Step(Prim.THUD, .5f, 0), it.steps[0]) }
        e("land", 0.5).let { near(.7f, it.steps[0].scale); assertEquals(Prim.THUD, it.steps[0].prim); assertEquals(listOf(50), it.timings); assertEquals(185, it.amps[0]) }
        e("hit", 1.0).let {
            assertEquals(listOf(Step(Prim.THUD, 1f, 0)), it.steps)
            val tail = it.tail!!
            assertEquals(300, tail.timings.sum())                          // the 300 ms falling rumble
            assertTrue(tail.amps.zipWithNext().all { (a, b) -> b < a })   // falling
        }
        e("hit", 0.4).let {
            assertEquals("the THUD is full for every hit (6.2: THUD 1)", listOf(Step(Prim.THUD, 1f, 0)), it.steps)
            assertEquals(255, it.amps[0])
            assertTrue("a zap's tail is lighter than a tumble's", it.tail!!.amps[0] < e("hit", 1.0).tail!!.amps[0])
        }
        e("warning", 0.5).let { assertEquals(2, it.steps.size); assertEquals(listOf(0, 80), it.steps.map { s -> s.atMs }); assertEquals(listOf(0, 20, 60, 20), it.plain) }
        e("warning", 1.0).let { assertEquals(3, it.steps.size) }      // the strike on this kart
        e("finish", 1.0).let {
            assertEquals(3, it.steps.size)
            assertTrue(it.steps.all { s -> s.prim == Prim.CLICK })
            assertTrue(it.steps.zipWithNext().all { (a, b) -> b.scale > a.scale && b.atMs > a.atMs })
            assertEquals(300, it.steps.last().atMs)
        }
        assertTrue(e("finish", 0.3).intensity < e("finish", 1.0).intensity)
        assertEquals(UiFeedback.CLOCK_TICK, e("uiMove", 0.3).ui)
        assertEquals(UiFeedback.CONFIRM, e("uiConfirm", 0.5).ui)
        assertEquals(UiFeedback.RELEASE, e("uiBack", 0.4).ui)
    }

    @Test fun kIsClampedAndNaNIsZero() {
        near(.7f, e("spark", 5.0).steps[0].scale)
        near(.3f, e("spark", -2.0).steps[0].scale)
        near(.3f, e("spark", Double.NaN).steps[0].scale)
        assertTrue(e("wall", 0.0).amps[0] >= 1)
    }

    @Test fun aWeakerEffectWaitsOutAStrongerOne() {
        val g = HapticGate()
        assertTrue(g.admit(1000, e("go")))                 // intensity 1, 60 ms
        assertFalse(g.admit(1030, e("count", 0.4)))        // weaker, inside go's duration: dropped
        assertTrue(g.admit(1061, e("count", 0.4)))         // after it: plays
        assertTrue(g.admit(1065, e("go")))                 // stronger replaces the weaker one
        assertTrue(g.admit(1070, e("go")))                 // equal replaces too
        g.reset()
        assertTrue(g.admit(1071, e("tap", 0.5)))           // haptic.stop clears what is playing
    }

    @Test fun primitivesAreSpacedByTheirRealLengths() {
        val emulator = mapOf(Prim.THUD to 101, Prim.CLICK to 12, Prim.TICK to 9, Prim.QUICK_FALL to 50)
        // hit: the tail waits for the THUD to end, and the effect lasts THUD + 300 ms, longer than the table's 340
        PrimPlan.of(e("hit", 0.4), emulator).let {
            assertEquals(listOf(0), it.delays); assertEquals(101, it.tailAtMs); assertEquals(401, it.lengthMs)
        }
        // finish: clicks at 0, 150, 300 from the start, so each delay counts from the end of the click before
        PrimPlan.of(e("finish"), emulator).let { assertEquals(listOf(0, 138, 138), it.delays); assertEquals(325, it.lengthMs) }
        PrimPlan.of(e("itemGet", 0.6), emulator).let { assertEquals(listOf(0, 61), it.delays) }
        // go: the QUICK_FALL follows the CLICK
        PrimPlan.of(e("go"), emulator).let { assertEquals(listOf(0, 0), it.delays); assertEquals(62, it.lengthMs) }
        // no lengths known: never shorter than the table says
        PrimPlan.of(e("hit", 1.0), emptyMap()).let { assertEquals(40, it.tailAtMs); assertEquals(340, it.lengthMs) }
    }

    @Test fun theGateHoldsForTheRealLength() {
        val g = HapticGate()
        assertTrue(g.admit(0, e("hit", 0.4), 401))
        assertFalse("inside the THUD and its tail", g.admit(380, e("land", 0.5)))
        assertTrue(g.admit(402, e("land", 0.5)))
    }

    @Test fun noMoreThanThirtyASecond() {
        val g = HapticGate()
        var played = 0
        for (i in 0 until 100) if (g.admit(10_000L + i * 5, e("tap", 0.5))) played++   // 100 taps in half a second
        assertEquals(30, played)
        assertTrue(g.admit(11_001, e("tap", 0.5)))          // a second after the first: room again
        val r = RateLimit()
        assertEquals(30, (0 until 40).count { r.take(0) })
        assertTrue(r.take(1000))
    }
}
