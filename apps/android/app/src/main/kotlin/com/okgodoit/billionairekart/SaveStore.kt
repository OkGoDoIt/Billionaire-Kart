package com.okgodoit.billionairekart

import android.util.Log
import androidx.core.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executor

/**
 * The native copy of the save (architecture 3.6.1): a dumb string store, one file per key, written atomically
 * (temp file, fsync, rename through AtomicFile). Writes are compare-and-set on the per-key stamp `at`, so a page holding
 * a stale view can never overwrite newer data: it gets the stored value back and merges.
 *
 * File: `filesDir/save/<key with ':' as '~'>.json`, content `{"at":<ms>,"v":"<string>"}`. An unreadable file counts as
 * absent. The folder is in Auto Backup (res/xml/data_extraction_rules.xml).
 *
 * The compare-and-set decision is made at once, in memory, on the caller's thread; the file write (with its fsync) runs
 * on [writer], which must run tasks one at a time in order (the app passes a single-thread executor, so the UI thread
 * never waits on the disk mid-race). A write that fails on disk is logged; the page's localStorage still holds the
 * value, and the next boot's reconcile writes it again (5.4).
 */
class SaveStore(private val dir: File, private val writer: Executor = Executor { it.run() }) {

    data class Entry(val v: String, val at: Long)

    sealed class Result {
        /** Written. */
        data object Accepted : Result()
        /** Refused because `base` did not match: the caller sends this stored value back as `store.changed`. */
        data class Conflict(val stored: Entry) : Result()
        /** Refused for a bad key or the caps; dropped and logged. */
        data class Rejected(val reason: String) : Result()
    }

    private val entries = LinkedHashMap<String, Entry>()
    /** Each entry as it stands in [snapshotJson]: a write makes one again, not the whole save with its ghosts. */
    private val texts = HashMap<String, String>()

    init {
        dir.mkdirs()
        dir.listFiles()?.sortedBy { it.name }?.forEach { f ->
            if (!f.name.endsWith(SUFFIX)) return@forEach
            val key = keyOf(f.name) ?: return@forEach
            read(f)?.let { entries[key] = it }
        }
    }

    @Synchronized fun get(key: String): Entry? = entries[key]

    @Synchronized fun snapshot(): Map<String, Entry> = LinkedHashMap(entries)

    /** Total stored characters, the measure the 20 MB cap uses. */
    @Synchronized fun totalSize(): Long = entries.values.sumOf { it.v.length.toLong() }

    @Synchronized
    fun set(key: String, value: String, at: Long, base: Long): Result {
        if (!KEY.matches(key)) return Result.Rejected("bad key")
        val current = entries[key]
        if (current != null) {
            if (base != current.at) return Result.Conflict(current)
        } else {
            // A key this store does not hold is written whatever its base (amendment 1 to 3.6.1): nothing here can be
            // lost, and a refusal could not be reported, since there is no stored value to send back.
            if (entries.size >= MAX_KEYS) return Result.Rejected("too many keys")
        }
        val newTotal = totalSize() - (current?.v?.length ?: 0) + value.length
        if (newTotal > MAX_TOTAL_CHARS) return Result.Rejected("over the size cap")
        val entry = Entry(value, at)
        entries[key] = entry
        texts.remove(key)
        val file = fileOf(key)
        writer.execute { if (!write(file, entry)) Log.e("BKSave", "write of $key failed") }
        return Result.Accepted
    }

    /** `{ "<key>": { "v": "<string>", "at": <ms> } }`, the shape of `BKShell.save`, as JSON text. */
    @Synchronized
    fun snapshotJson(): String = entries.entries.joinToString(",", "{", "}") { (k, e) ->
        texts.getOrPut(k) { JSONObject.quote(k) + ":" + JSONObject().put("v", e.v).put("at", e.at) }
    }

    private fun fileOf(key: String) = File(dir, key.replace(':', '~') + SUFFIX)

    private fun write(file: File, entry: Entry): Boolean {
        val atomic = AtomicFile(file)
        val out = try { atomic.startWrite() } catch (e: Exception) { return false }
        return try {
            out.write(JSONObject().put("at", entry.at).put("v", entry.v).toString().toByteArray(Charsets.UTF_8))
            atomic.finishWrite(out) // fsync, then rename over the old file
            true
        } catch (e: Exception) {
            atomic.failWrite(out)
            false
        }
    }

    companion object {
        private fun read(file: File): Entry? = try {
            val o = JSONObject(String(AtomicFile(file).readFully(), Charsets.UTF_8))
            val v = o.opt("v")
            val at = stamp(o.opt("at"))
            if (v is String && at != null) Entry(v, at) else null
        } catch (e: Exception) {
            null
        }

        /** One entry straight from the disk, for a part of the app that runs without the game. */
        fun peek(dir: File, key: String): Entry? = read(File(dir, key.replace(':', '~') + SUFFIX))

        /** Keys the web may mirror (3.4). */
        val KEY = Regex("^billionaire-kart-v2(:[A-Za-z0-9._:-]{1,120})?$")
        /** One ghost per track and engine class, and the main save: sixteen tracks pass 64. The same in every app. */
        const val MAX_KEYS = 256
        const val MAX_TOTAL_CHARS = 20L * 1024 * 1024
        private const val SUFFIX = ".json"

        /** Stamps are integer ms below 9e15 (the same rule as iOS): `at` above 0, `base` 0 or above. */
        private const val STAMP_MAX = 9e15

        /** [o] as a stamp, or null when it is not a whole number in range ([allowZero] for `base`, where 0 means absent). */
        fun stamp(o: Any?, allowZero: Boolean = false): Long? {
            val d = (o as? Number)?.toDouble() ?: return null
            if (!d.isFinite() || d != Math.floor(d) || d >= STAMP_MAX || d < 0 || (d == 0.0 && !allowZero)) return null
            return d.toLong()
        }

        fun keyOf(fileName: String): String? {
            if (!fileName.endsWith(SUFFIX)) return null
            val key = fileName.removeSuffix(SUFFIX).replace('~', ':')
            return if (KEY.matches(key)) key else null
        }
    }
}
