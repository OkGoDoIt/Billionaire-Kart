package com.okgodoit.billionairekart

import android.hardware.BatteryState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The controller slot table (3.6.11): lowest free slot first, in connection order, four at most. */
class PadsTest {
    @Test fun slotsGoLowestFreeFirstInConnectionOrder() {
        val s = PadSlots()
        assertEquals(0, s.add(11))
        assertEquals(1, s.add(12))
        assertEquals(2, s.add(13))
        assertEquals(1, s.add(12))                 // a device keeps its slot
        assertEquals(1, s.remove(12))
        assertEquals(-1, s.remove(12))
        assertEquals(1, s.add(14))                 // the lowest free slot, not the end
        assertEquals(3, s.add(15))
        assertEquals(-1, s.add(16))                // four at most
        assertEquals(listOf(0 to 11, 1 to 14, 2 to 13, 3 to 15), s.taken())
        assertEquals(14, s.deviceAt(1))
        assertNull(s.deviceAt(4))
        assertNull(s.deviceAt(-1))
        s.remove(11)
        assertEquals(0, s.add(16))
        s.clear()
        assertEquals(emptyList<Pair<Int, Int>>(), s.taken())
    }

    @Test fun rowsOfPadsChanged() {
        val xb = PadInfo.of(0, "Xbox Wireless Controller", 0x045e, 0x0b13, true)
        assertEquals(PadInfo(0, "Xbox Wireless Controller", "045e", "0b13", true, "xb"), xb)
        val j = xb.toJson()
        assertEquals("045e", j.getString("vendor"))
        assertEquals(true, j.getBoolean("rumble"))
        assertEquals("ps", PadInfo.of(1, "Wireless Controller", 0x054c, 0x0ce6, true).family)
        assertEquals("nin", PadInfo.of(2, "Pro Controller", 0x057e, 0x2009, false).family)
        val unknown = PadInfo.of(3, null, 0, 0, false)
        assertEquals(PadInfo(3, "", null, null, false, "other"), unknown)
        assertEquals(true, unknown.toJson().isNull("vendor"))
        assertEquals(120, PadInfo.of(0, "x".repeat(300), 1, 1, false).name.length)
    }

    @Test fun lowBatteryIsOnlySentForADepletedControllerRunningOnBattery() {
        val pad = PadInfo.of(0, "Gamepad", 0, 0, true)
        fun row(fraction: Float, status: Int = BatteryState.STATUS_DISCHARGING, present: Boolean = true) =
            pad.toJson(PadInfo.lowBattery(present, status, fraction))
        assertEquals(true, row(.15f).getBoolean("lowBattery"))
        assertEquals(true, row(0f).getBoolean("lowBattery"))
        assertEquals(pad.toJson().length() + 1, row(.12f).length())
        for (bad in listOf(Float.NaN, -.01f, .151f, 1f)) assertEquals(false, row(bad).has("lowBattery"))
        for (state in listOf(BatteryState.STATUS_CHARGING, BatteryState.STATUS_NOT_CHARGING, BatteryState.STATUS_UNKNOWN, BatteryState.STATUS_FULL))
            assertEquals(false, row(.01f, state).has("lowBattery"))
        assertEquals(false, row(.1f, present = false).has("lowBattery"))
    }

    @Test fun motorStrength() {
        assertEquals(0, motorAmp(0.0))
        assertEquals(0, motorAmp(-1.0))
        assertEquals(0, motorAmp(Double.NaN))
        assertEquals(1, motorAmp(0.001))
        assertEquals(204, motorAmp(0.8))
        assertEquals(255, motorAmp(1.0))
        assertEquals(255, motorAmp(7.0))
    }
}
