package com.okgodoit.billionairekart

import android.app.ActivityManager.RunningAppProcessInfo
import android.app.ApplicationExitInfo
import android.net.NetworkCapabilities
import android.os.BatteryManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** What device.info says: only what is known, in the contract's words, and device.changed no more than once a second. */
class DeviceInfoTest {
    @Test fun androidsWordsBecomeTheContracts() {
        fun over(vararg t: Int) = DeviceInfo.kind { it in t }
        assertEquals("none", DeviceInfo.kind(null))
        assertEquals("wifi", over(NetworkCapabilities.TRANSPORT_WIFI, NetworkCapabilities.TRANSPORT_VPN))
        assertEquals("cellular", over(NetworkCapabilities.TRANSPORT_CELLULAR))
        assertEquals("wired", over(NetworkCapabilities.TRANSPORT_ETHERNET))
        assertEquals("other", over(NetworkCapabilities.TRANSPORT_BLUETOOTH))
        assertEquals(listOf("nominal", "fair", "fair", "serious", "critical", "critical", "critical", null), (0..7).map(DeviceInfo::word))
        assertEquals(listOf("arm64", "arm", "x64", "riscv64", null), listOf("arm64-v8a", "armeabi-v7a", "x86_64", "riscv64", null).map(DeviceInfo::arch))
        assertNull(DeviceInfo.installer("com.android.vending", "play"))
        assertEquals("com.android.vending", DeviceInfo.installer("com.android.vending", "dev"))
        assertEquals("com.sec.android.app.samsungapps", DeviceInfo.installer("com.sec.android.app.samsungapps", "play"))
    }

    @Test fun whatIsNotKnownIsLeftOut() {
        assertEquals(mapOf("model" to "Pixel 9", "metered" to false, "refreshHz" to 0),
            DeviceInfo.known(mapOf("model" to "Pixel 9", "maker" to "", "osVersion" to null, "metered" to false, "refreshHz" to 0)))
        val charging = BatteryManager.BATTERY_STATUS_CHARGING
        assertEquals(mapOf("battery" to 0.8, "charging" to true), DeviceInfo.battery(true, 84, 100, charging))
        assertEquals(mapOf("battery" to 0.1, "charging" to false), DeviceInfo.battery(true, 10, 200, BatteryManager.BATTERY_STATUS_DISCHARGING))
        assertEquals(emptyMap<String, Any>(), DeviceInfo.battery(false, 100, 100, charging))
        assertEquals(emptyMap<String, Any>(), DeviceInfo.battery(true, -1, 0, 0))
        assertEquals(listOf(740L, -1L, -1L, -1L), listOf(DeviceInfo.launch(1000, 1740), DeviceInfo.launch(0, 1740), DeviceInfo.launch(1000, 900), DeviceInfo.launch(1000, 3_600_000)))
    }

    @Test fun theLastRunEndedInTheContractsWords() {
        val front = RunningAppProcessInfo.IMPORTANCE_FOREGROUND
        val cached = RunningAppProcessInfo.IMPORTANCE_CACHED
        fun all(importance: Int, vararg r: Int) = r.map { DeviceInfo.exit(it, importance) }
        assertEquals(listOf("crash", "crash", "anr", "memory"), all(front, ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE,
            ApplicationExitInfo.REASON_ANR, ApplicationExitInfo.REASON_LOW_MEMORY))
        assertEquals(listOf("normal", "normal", "normal", "normal"), all(cached, ApplicationExitInfo.REASON_LOW_MEMORY, ApplicationExitInfo.REASON_USER_REQUESTED,
            ApplicationExitInfo.REASON_EXIT_SELF, ApplicationExitInfo.REASON_PACKAGE_UPDATED))
        assertEquals(listOf(null, null, null), all(front, ApplicationExitInfo.REASON_UNKNOWN, ApplicationExitInfo.REASON_SIGNALED, ApplicationExitInfo.REASON_OTHER))
    }

    @Test fun changesGoToAPageThatAskedOnceASecondAndTheLastStateGetsThrough() {
        var t = 5_000L
        val sent = mutableListOf<Pair<Long, Any?>>()
        val timers = mutableListOf<Pair<Long, () -> Unit>>()
        val c = DeviceInfo.Changes({ t }, { ms, fn -> timers += t + ms to fn }) { sent += t to it["thermal"] }
        fun saw(word: String) = c.saw(mapOf("thermal" to word))
        fun pass(ms: Long) { t += ms; timers.filter { it.first <= t }.also { timers -= it.toSet() }.forEach { it.second() } }
        saw("fair"); assertEquals(0, sent.size) // nobody asked
        c.page(mapOf("thermal" to "fair"))
        saw("fair"); assertEquals(0, sent.size) // nothing changed
        saw("serious"); pass(100); saw("critical"); pass(100); saw("fair"); pass(800)
        assertEquals(listOf<Pair<Long, Any?>>(5_000L to "serious", 6_000L to "fair"), sent)
        saw("nominal"); saw("fair"); pass(2_000); assertEquals(2, sent.size) // back to what the page knows
        saw("nominal"); saw("fair"); c.page(null); pass(2_000)
        assertEquals(listOf<Pair<Long, Any?>>(8_000L to "nominal"), sent.drop(2)) // and nothing to a page that has not asked
    }
}
