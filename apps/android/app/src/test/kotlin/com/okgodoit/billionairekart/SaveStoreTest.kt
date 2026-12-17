package com.okgodoit.billionairekart

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** The native save guards data: compare-and-set, survives a restart, never trusts a torn file, keeps its caps. */
class SaveStoreTest {
    @get:Rule val tmp = TemporaryFolder()

    private val main = "billionaire-kart-v2"
    private val ghost = "billionaire-kart-v2:ghost:silicon-valley:150"

    @Test fun firstWriteNeedsBaseZeroAndChains() {
        val s = SaveStore(tmp.root)
        assertEquals(SaveStore.Result.Accepted, s.set(main, "{\"a\":1}", 1000, 0))
        // the page's next write carries the previous stamp as its base
        assertEquals(SaveStore.Result.Accepted, s.set(main, "{\"a\":2}", 2000, 1000))
        assertEquals(SaveStore.Entry("{\"a\":2}", 2000), s.get(main))
    }

    @Test fun staleWriteIsRefusedWithTheStoredValue() {
        val s = SaveStore(tmp.root)
        s.set(main, "newer", 5000, 0)
        // a page that believes the key is absent (base 0), or saw an older stamp, must not overwrite
        val r1 = s.set(main, "older", 6000, 0)
        assertEquals(SaveStore.Result.Conflict(SaveStore.Entry("newer", 5000)), r1)
        val r2 = s.set(main, "older", 7000, 4000)
        assertEquals(SaveStore.Result.Conflict(SaveStore.Entry("newer", 5000)), r2)
        assertEquals("newer", s.get(main)!!.v)
        // after merging, the page writes again with base = the stored stamp
        assertEquals(SaveStore.Result.Accepted, s.set(main, "merged", 8000, 5000))
        assertEquals("merged", s.get(main)!!.v)
    }

    @Test fun anAbsentKeyIsWrittenWhateverItsBase() {
        // Amendment 1 to 3.6.1: the writer saw a stamp this store does not have (another copy of the app wrote it, or
        // the native file was lost); nothing here can be lost, so the write is taken, and it chains as usual.
        val s = SaveStore(tmp.root)
        assertEquals(SaveStore.Result.Accepted, s.set(main, "x", 2000, 1000))
        assertEquals(SaveStore.Entry("x", 2000), s.get(main))
        assertEquals(SaveStore.Entry("x", 2000), SaveStore(tmp.root).get(main))
        assertEquals(SaveStore.Result.Accepted, s.set(main, "y", 3000, 2000))
        // once the key is held, a base that does not match is a conflict again
        assertEquals(SaveStore.Result.Conflict(SaveStore.Entry("y", 3000)), s.set(main, "z", 4000, 1000))
        // the caps still hold for a new key with any base
        val full = SaveStore(tmp.newFolder())
        for (i in 0 until SaveStore.MAX_KEYS) full.set("$main:k$i", "x", 1, 0)
        assertTrue(full.set("$main:extra", "x", 9, 77) is SaveStore.Result.Rejected)
    }

    @Test fun decidesAtOnceAndWritesInOrderOffTheCallersThread() {
        val queued = ArrayDeque<Runnable>()
        val s = SaveStore(tmp.root) { queued.addLast(it) }
        assertEquals(SaveStore.Result.Accepted, s.set(main, "one", 1000, 0))
        // the next write chains on the in-memory stamp before the first reached the disk
        assertEquals(SaveStore.Result.Accepted, s.set(main, "two", 2000, 1000))
        assertTrue(s.set(main, "stale", 3000, 1000) is SaveStore.Result.Conflict)
        assertEquals(0, tmp.root.listFiles()!!.size)
        while (queued.isNotEmpty()) queued.removeFirst().run()
        assertEquals(SaveStore.Entry("two", 2000), SaveStore(tmp.root).get(main))
    }

    @Test fun survivesARestartAndKeepsUnicode() {
        val value = "{\"name\":\"Zoë \\\"Rocket\\\" 🚀\",\"line\":\"a\\u2028b\"}"
        SaveStore(tmp.root).apply {
            set(main, value, 1234, 0)
            set(ghost, "{\"time\":61.2}", 99, 0)
        }
        val again = SaveStore(tmp.root)
        assertEquals(SaveStore.Entry(value, 1234), again.get(main))
        assertEquals(SaveStore.Entry("{\"time\":61.2}", 99), again.get(ghost))
        assertTrue(File(tmp.root, "billionaire-kart-v2~ghost~silicon-valley~150.json").exists())
        again.set(ghost, "{\"time\":60.1}", 100, 99) // one entry is made again, the other is the one from before
        again.snapshotJson(); again.set(ghost, "{\"time\":59.9}", 101, 100)
        val snap = org.json.JSONObject(again.snapshotJson())
        assertEquals("{\"time\":59.9}", snap.getJSONObject(ghost).getString("v"))
        assertEquals(value, snap.getJSONObject(main).getString("v"))
        assertEquals(1234L, snap.getJSONObject(main).getLong("at"))
        assertEquals(SaveStore.Entry(value, 1234), SaveStore.peek(tmp.root, main))
    }

    @Test fun unreadableFileCountsAsAbsent() {
        File(tmp.root, "billionaire-kart-v2.json").writeText("{\"at\":12,\"v\":\"half")
        File(tmp.root, "billionaire-kart-v2~ghost~x.json").writeText("{\"at\":12,\"v\":null}")
        File(tmp.root, "not-ours.json").writeText("{\"at\":1,\"v\":\"x\"}")
        val s = SaveStore(tmp.root)
        assertNull(s.get(main))
        assertTrue(s.snapshot().isEmpty())
        // absent, so a first write with base 0 is taken and replaces the torn file
        assertEquals(SaveStore.Result.Accepted, s.set(main, "ok", 50, 0))
        assertEquals("ok", SaveStore(tmp.root).get(main)!!.v)
    }

    @Test fun refusesKeysOutsideThePattern() {
        val s = SaveStore(tmp.root)
        for (bad in listOf("other", "billionaire-kart-v2:", "billionaire-kart-v2:../x", "billionaire-kart-v2:a/b", "bk-store-at", "billionaire-kart-tally")) {
            assertTrue(bad, s.set(bad, "x", 1, 0) is SaveStore.Result.Rejected)
        }
        assertEquals(0, tmp.root.listFiles()!!.size)
    }

    @Test fun keepsTheKeyAndSizeCaps() {
        assertEquals("the same in every app", 256, SaveStore.MAX_KEYS)
        val s = SaveStore(tmp.root)
        for (i in 0 until SaveStore.MAX_KEYS) assertEquals(SaveStore.Result.Accepted, s.set("$main:k$i", "x", 1, 0))
        assertTrue(s.set("$main:one-more", "x", 1, 0) is SaveStore.Result.Rejected)
        // an existing key can still be rewritten
        assertEquals(SaveStore.Result.Accepted, s.set("$main:k0", "y", 2, 1))
        assertEquals("all of them come back after a restart", SaveStore.MAX_KEYS, SaveStore(tmp.root).snapshot().size)

        val big = SaveStore(tmp.newFolder())
        val chunk = "a".repeat(3 * 1024 * 1024)
        for (i in 0 until 6) assertEquals(SaveStore.Result.Accepted, big.set("$main:g$i", chunk, 1, 0))
        assertTrue(big.set("$main:g6", chunk, 1, 0) is SaveStore.Result.Rejected) // 21 MB > 20 MB
        assertNull(big.get("$main:g6"))
    }

    @Test fun fileNamesMapBackToKeys() {
        assertEquals(ghost, SaveStore.keyOf("billionaire-kart-v2~ghost~silicon-valley~150.json"))
        assertEquals(main, SaveStore.keyOf("billionaire-kart-v2.json"))
        assertNull(SaveStore.keyOf("billionaire-kart-v2.json.new"))
    }

    /** The table every shell's store tests share (save-store review): stamps and keys the three stores treat alike. */
    @Test fun stampAndKeyRulesMatchTheOtherShells() {
        // at: a whole number of ms, above 0, below 9e15
        assertNull("at 0", SaveStore.stamp(0))
        assertNull("fractional at", SaveStore.stamp(1.5))
        assertNull("negative at", SaveStore.stamp(-1))
        assertNull("at 9e15", SaveStore.stamp(9e15))
        assertNull("NaN", SaveStore.stamp(Double.NaN))
        assertNull("a string", SaveStore.stamp("1000"))
        assertEquals(1_765_000_000_000L, SaveStore.stamp(1_765_000_000_000L))
        assertEquals(1000L, SaveStore.stamp(1000.0)) // 1e3 in JSON
        // base: the same, except that 0 means "absent"
        assertEquals(0L, SaveStore.stamp(0, allowZero = true))
        assertNull("negative base", SaveStore.stamp(-5, allowZero = true))
        assertNull("fractional base", SaveStore.stamp(0.5, allowZero = true))
        // a key ending in a newline is not a key
        val s = SaveStore(tmp.root)
        assertTrue(s.set("$main\n", "x", 1000, 0) is SaveStore.Result.Rejected)
        assertTrue(s.set("$main:ghost\n", "x", 1000, 0) is SaveStore.Result.Rejected)
        // an absent key with a non-zero base is written, and the next write chains on it
        assertEquals(SaveStore.Result.Accepted, s.set(main, "a", 2000, 1500))
        assertEquals(SaveStore.Result.Accepted, s.set(main, "b", 3000, 2000))
        assertEquals(SaveStore.Entry("b", 3000), SaveStore(tmp.root).get(main))
    }

    @Test fun filesWithABadStampCountAsAbsent() {
        File(tmp.root, "billionaire-kart-v2.json").writeText("{\"at\":0,\"v\":\"zero\"}")
        File(tmp.root, "billionaire-kart-v2~a.json").writeText("{\"at\":12.5,\"v\":\"half\"}")
        File(tmp.root, "billionaire-kart-v2~b.json").writeText("{\"at\":-3,\"v\":\"neg\"}")
        File(tmp.root, "billionaire-kart-v2~c.json").writeText("{\"at\":9000000000000000,\"v\":\"far\"}")
        File(tmp.root, "billionaire-kart-v2~d.json").writeText("{\"at\":77,\"v\":\"ok\"}")
        val s = SaveStore(tmp.root)
        assertEquals(mapOf("$main:d" to SaveStore.Entry("ok", 77)), s.snapshot())
    }
}
