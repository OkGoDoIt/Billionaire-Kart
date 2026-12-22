package com.okgodoit.billionairekart

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.security.MessageDigest
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import kotlin.math.abs

/** One file of a version, by content. */
data class GameFile(val hash: String, val size: Int)

/** `bundle.json` as the site builder writes it, checked line by line. */
class GameManifest private constructor(
    val sha: String, val at: Long, val contract: Int, val race: String,
    /** "" for the game itself, else the name of the one with other words and pictures (tools/build-site.mjs). */
    val edition: String, val files: Map<String, GameFile>,
) {
    companion object {
        const val MAX_BYTES = 2 shl 20
        const val MAX_FILES = 5000
        const val MAX_FILE_BYTES = 20 shl 20
        const val MAX_TOTAL_BYTES = 300L shl 20
        val SHA = Regex("[0-9a-f]{40}")
        private val HASH = Regex("[0-9a-f]{64}")
        val RACE = Regex("[0-9a-f]{8,64}")
        private val PATH = Regex("[A-Za-z0-9_][A-Za-z0-9._-]*(/[A-Za-z0-9_][A-Za-z0-9._-]*)*")

        /** The list, or null unless every line of it is safe. */
        fun read(text: String?): GameManifest? = try {
            val m = JSONObject(text ?: "")
            val list = m.getJSONObject("files")
            require(m.getInt("v") == 1 && SHA.matches(m.getString("sha")) && RACE.matches(m.getString("race")) && list.length() <= MAX_FILES && list.has("index.html"))
            var total = 0L
            val files = HashMap<String, GameFile>(list.length() * 2)
            for (path in list.keys()) {
                val f = list.getJSONArray(path)
                val size = f.getInt(1)
                require(path.length <= 200 && PATH.matches(path) && f.length() == 2 && HASH.matches(f.getString(0)) && size in 0..MAX_FILE_BYTES)
                files[path] = GameFile(f.getString(0), size)
                total += size
            }
            require(total <= MAX_TOTAL_BYTES)
            require(!m.has("edition") || m.get("edition") is String)
            GameManifest(m.getString("sha"), m.getLong("at"), m.getInt("contract"), m.getString("race"), m.optString("edition"), files)
        } catch (e: Exception) { null }
    }
}

/** One copy of the game. [found]: a downloaded version's files, each a [File] or a path in the shipped copy. */
class GameVersion(
    val sha: String, val at: Long, val race: String, val files: Map<String, GameFile>,
    val found: Map<String, Any>? = null, val missing: List<String> = emptyList(),
) {
    val downloaded get() = found != null
}

/**
 * The copies of the game on this device: the one the app shipped with, at most two downloaded ones, and one that Online
 * asked for because a store player is on it (a kept version: it runs while the player is in Online, and no launch picks it)
 * (docs/native/offline-updates.md has the rules; `apps/desktop/versions.js` and `GameVersions.swift` are the same thing
 * for the other apps). A version is its bundle.json plus files found by their SHA-256, in the shipped copy or in `f/`, so
 * an update is only the files that changed, and nothing the network says ever becomes a path on disk.
 *
 * `state.json` says what may load: it is written whole, and it is the only thing that switches versions. Called on the
 * main thread, except that pages ask for files on theirs; updates run on threads of their own and answer through [post].
 */
class GameVersions(
    /** The shipped copy's bundle.json. */
    shippedList: String?,
    private val dir: File,
    private val origin: String,
    enabled: Boolean,
    private val post: (() -> Unit) -> Unit,
    private val log: (String) -> Unit,
    /** The time of day, ms. */
    private val now: () -> Long = System::currentTimeMillis,
) {
    private class Kept(val sha: String, var tries: Int = 0, /** The site serves it although it is older than the app's own copy. */ var asked: Boolean = false)
    /** The last version kept for store builds that was here. [started]: it has reached its title. */
    private class Visit(val sha: String, val race: String, var started: Boolean = false)
    private class Job { @Volatile var stopped = false; val open: MutableSet<HttpURLConnection> = Collections.newSetFromMap(ConcurrentHashMap()); lateinit var thread: Thread }
    private class Stopped : IOException("stopped")

    private val list = GameManifest.read(shippedList)
    val enabled = enabled && list != null
    private val edition = list?.edition ?: ""
    val shipped = GameVersion(list?.sha ?: "", list?.at ?: 0, list?.race ?: "", list?.files ?: emptyMap())
    private val pathOfHash = shipped.files.entries.associate { it.value.hash to it.key }
    /** The version the page is running. */
    @Volatile var running = shipped
        private set
    /** The connection costs by the byte: a big update waits, unless a player does. */
    @Volatile var metered = false
    private var next: Kept? = null
    private var good: Kept? = null
    private var kept: Visit? = null
    /** A kept version that is ready, for [wanted]. */
    private var coming: GameVersion? = null
    /** The kept version that is running, if one is. */
    @Volatile var visiting: GameVersion? = null
        private set
    private var bad = listOf<String>()
    /** The last one that used up its tries, and when: left alone for a day, unless a player asks for it. */
    private var later: Pair<String, Long>? = null
    /** Versions that did not start since this launch: not again by themselves until the next one. */
    private val benched = HashSet<String>()
    @Volatile private var job: Job? = null
    val updating get() = job != null
    /** What the last quiet check came to, and when, for device.info. One that was stopped came to nothing. */
    var checked: Pair<String, Long>? = null
        private set
    /** How one file is fetched from the site (path and query, most bytes); the tests put a stand-in here. */
    internal var fetch: ((String, Int, () -> Boolean) -> ByteArray)? = null

    init {
        if (!this.enabled) dir.deleteRecursively()
        else try {
            val s = JSONObject(File(dir, "state.json").readText())
            fun one(name: String) = s.optJSONObject(name)?.let { Kept(it.getString("sha"), it.optInt("tries"), it.optBoolean("asked")) }?.takeIf { GameManifest.SHA.matches(it.sha) }
            if (s.getInt("v") == 1) {
                next = one("next")
                good = one("good")
                kept = s.optJSONObject("kept")?.let { Visit(it.getString("sha"), it.getString("race"), it.optBoolean("started")) }
                    ?.takeIf { GameManifest.SHA.matches(it.sha) && GameManifest.RACE.matches(it.race) }
                if (s.optString("shipped") == shipped.sha) {
                    bad = s.optJSONArray("bad")?.let { a -> List(a.length()) { a.getString(it) } } ?: emptyList()
                    later = s.optJSONObject("later")?.let { it.getString("sha") to it.getLong("at") }
                } else { // the app itself was updated: its own copy, unless a download is newer still
                    next?.asked = false
                    good?.asked = false
                    save()
                }
            }
        } catch (e: Exception) { /* none yet, or unreadable: the shipped copy */ }
    }

    // ---- which version loads ------------------------------------------------------------------------------------------

    /** The version to load now: never a kept one. Anything that cannot be used is dropped on the way. */
    @Synchronized fun pick(): GameVersion = pick(listOf(true, false))
    private fun pick(which: List<Boolean>): GameVersion {
        if (!enabled) return shipped
        for (isNext in which) {
            val want = (if (isNext) next else good) ?: continue
            if (want.sha in benched) continue
            val spent = want.tries >= LAUNCHES
            val v = if (spent) null else open(want.sha)
            if (v != null && (v.at > shipped.at || want.asked)) return v
            log("versions: ${want.sha.take(7)} dropped (${if (v != null) "the app came with a newer one" else if (spent) "it never started" else "not complete"})")
            if (spent) later = want.sha to now()
            if (isNext) next = null else good = null
            save()
        }
        return shipped
    }

    /** The version the page asked for: the kept one that is ready, else the usual one. That is also the way back from a kept one. */
    @Synchronized fun wanted(): GameVersion = coming ?: pick()

    /** A page is being loaded from this version. */
    @Synchronized fun loading(v: GameVersion) {
        if (v === coming) {
            visiting = v
            coming = null
        } else if (v !== visiting) visiting = null
        running = v
        next?.takeIf { it.sha == v.sha }?.let { it.tries++; save() }
    }

    /** The player left while it was loading: if it never comes back from there, that says nothing about the version. */
    @Synchronized fun left() {
        next?.takeIf { it.sha == running.sha && it.tries > 0 }?.let { it.tries--; save() }
    }

    /** It reached the title: the one to go back to from now on. */
    @Synchronized fun booted(v: GameVersion) {
        benched -= v.sha
        kept?.takeIf { it.sha == v.sha && !it.started }?.let { it.started = true; save() }
        val n = next?.takeIf { it.sha == v.sha }
        if (n == null) {
            good?.takeIf { it.sha == v.sha && it.tries > 0 }?.let { it.tries = 0; save() }
            return
        }
        good = Kept(n.sha, 0, n.asked)
        next = null
        later = null
        save()
        clean(null)
    }

    /**
     * It did not, and the one before it loads instead. [broken]: the game's own code failed. Only that, in a version that
     * has never started and with every file intact, rules the commit out for good. Anything else (a slow start, a lost
     * process) may be this device's moment: it gets another try at the next launch, and after two in a row a day later,
     * or whenever a player goes online.
     */
    @Synchronized fun failed(v: GameVersion, why: String, broken: Boolean = false) {
        if (v === visiting) visiting = null
        if (!v.downloaded) return log("versions: ${v.sha.take(7)}, the copy the app came with, would not start ($why)")
        val proven = good?.takeIf { it.sha == v.sha }
        val damaged = sweep(v)
        val visit = kept?.takeIf { it.sha == v.sha }
        val out = damaged == 0 && broken && proven == null && visit?.started != true
        log("versions: ${v.sha.take(7)} would not start ($why${if (damaged > 0) "; $damaged damaged files removed" else ""})")
        if (out) bad = (bad + v.sha).takeLast(5)
        else if (damaged == 0) {
            benched += v.sha
            proven?.let { it.tries++ }
        }
        if (visit != null && (out || damaged > 0)) kept = null // else the player may try it again
        // damaged: the next check fetches what is missing, and it is as new
        fun over(k: Kept?) = k != null && k.sha == v.sha && (out || damaged > 0 || k.tries >= LAUNCHES)
        val spent = over(next) || over(good)
        if (over(next)) next = null
        if (over(good)) good = null
        if (spent && !out && damaged == 0) later = v.sha to now()
        save()
    }

    /**
     * It reached the title, and then its page kept crashing until the shipped copy took its place. No launch picks it again:
     * like one that used up its tries it is left alone for a day, unless a player goes online. A newer one comes at once.
     */
    @Synchronized fun keptCrashing(v: GameVersion) {
        if (!v.downloaded) return
        val damaged = sweep(v) // then the next check fetches what is missing, and it is as new
        log("versions: ${v.sha.take(7)} kept crashing${if (damaged > 0) "; $damaged damaged files removed" else ""}")
        if (damaged == 0) {
            benched += v.sha
            later = v.sha to now()
        }
        if (next?.sha == v.sha) next = null
        if (good?.sha == v.sha) good = null
        save()
    }

    /**
     * Removes every downloaded file of this version that is not what it should be (worn storage, a write cut short);
     * returns how many. Reading them all is worth it only once something has gone wrong.
     */
    private fun sweep(v: GameVersion): Int = v.found!!.values.filterIsInstance<File>().distinct().count {
        val whole = try { sha256(it.readBytes()) == it.name } catch (e: IOException) { false }
        if (!whole) it.delete()
        !whole
    }

    /** Where a file with this content is (a path in the shipped copy, or a [File]), or null. */
    private fun have(f: GameFile): Any? = pathOfHash[f.hash] ?: File(dir, "f/${f.hash}").takeIf { it.length() == f.size.toLong() && it.isFile }

    /** A picture or sound that only changed may lag behind: its older self stands in until it arrives. Code never does. */
    private fun standIn(path: String): String? = path.takeIf { MEDIA.containsMatchIn(it) && it in shipped.files }

    /** A downloaded version's bundle.json, or null. */
    private fun manifest(sha: String): GameManifest? = GameManifest.read(try { File(dir, "$sha.json").readText() } catch (e: IOException) { null })

    /** A downloaded version with every path resolved, or null if something it cannot do without is gone. */
    private fun open(sha: String): GameVersion? {
        val m = manifest(sha) ?: return null
        if (m.sha != sha || m.contract > CONTRACT || m.edition != edition) return null
        val found = HashMap<String, Any>(m.files.size * 2)
        val missing = mutableListOf<String>()
        for ((path, f) in m.files) found[path] = have(f) ?: standIn(path)?.also { missing += path } ?: return null
        return GameVersion(m.sha, m.at, m.race, m.files, found, missing)
    }

    // ---- getting a newer one --------------------------------------------------------------------------------------------

    /**
     * Bring the version the site serves onto the device. [done] gets "ready" ([pick] now gives it), "current" (nothing to
     * do), "failed", or "store" (only a new app can run it, or this app may not update itself). [online]: a player is
     * waiting to race, so any version the site serves will do, newer or older, and changed pictures may follow later.
     * [kept]: not the site's version but the one it keeps for store builds with this race version, for [wanted] only.
     * [progress] gets the bytes done and all of them.
     */
    fun update(online: Boolean, kept: String? = null, progress: (Long, Long) -> Unit, done: (String) -> Unit) {
        if (!enabled) return done(if (online) "store" else "current")
        val before = job
        if (before != null && !online) return done("current")
        before?.let(::stop) // a quiet check gives way; what it fetched is kept
        val mine = Job()
        job = mine
        mine.thread = thread(name = "game-update", isDaemon = true, priority = Thread.MIN_PRIORITY) {
            before?.thread?.join()
            val result = try {
                val tell = { a: Long, b: Long -> post { progress(a, b) } }
                if (kept != null) bringKept(mine, kept, tell) else bring(mine, online, tell)
            } catch (e: Exception) {
                log("versions: not updated: ${if (mine.stopped) "stopped" else e.message ?: e.javaClass.simpleName}")
                "failed"
            }
            post {
                if (job === mine) job = null
                if (!online && !mine.stopped) checked = result to now()
                done(result)
            }
        }
    }

    /** A race began: nothing may compete with it. True if something was stopped. */
    fun stop(): Boolean = job?.let { stop(it); true } ?: false
    private fun stop(j: Job) {
        j.stopped = true
        thread(isDaemon = true) { j.open.forEach { it.disconnect() } } // closing a socket is network work
    }

    private fun bring(job: Job, online: Boolean, progress: (Long, Long) -> Unit): String {
        if (online) synchronized(this) { coming = null }
        val live = String(get(job, "version.txt", 100)).trim()
        if (!GameManifest.SHA.matches(live)) throw IOException("the site did not answer with a version") // a sign-in page, an error page
        val away = visiting != null && !(online && live == running.sha)
        val has = if (away) synchronized(this) { pick(listOf(false)) } else running // on a kept version, the usual one is what may be behind
        if (live == has.sha) withdraw(live, has)
        var run = if (away) pick() else has
        if (away && online && live == run.sha) return "ready" // it never left the device
        if (live == run.sha && run.missing.isEmpty()) return "current"
        synchronized(this) {
            if (live in bad) {
                withdraw(live, has)
                throw IOException("${live.take(7)} does not work on this device")
            }
            if (!online && (live in benched || later?.let { it.first == live && abs(now() - it.second) < LATER_MS } == true)) {
                withdraw(live, has)
                log("versions: ${live.take(7)} did not start here; not again yet")
                return "current"
            }
            if (live == next?.sha && live !in benched && open(live) != null) return "ready"
        }
        val text = String(get(job, "bundle.json", GameManifest.MAX_BYTES))
        val m = GameManifest.read(text) ?: throw IOException("the site did not answer with a list of files")
        // what was asked above is about the version in version.txt: a deploy between the two requests must not bring in another
        if (m.sha != live) throw IOException("the site changed during the update")
        sameEdition(m)
        withdraw(live, has, m.at)
        if (away) run = pick()
        if (m.contract > CONTRACT) return "store"
        // by itself the app only moves forward, or back when the site went back from a version it got here
        if (!online && m.sha != run.sha && m.at <= run.at && !run.downloaded) return "current"

        bringFiles(job, m, "", online, progress)
        if (m.sha == run.sha) {
            log("versions: the rest of the pictures are here")
            return "current"
        }
        synchronized(this) {
            write(File(dir, "${m.sha}.json"), text.toByteArray())
            if (open(m.sha) == null) throw IOException("not complete after all")
            next = Kept(m.sha, 0, m.at <= shipped.at)
            benched -= m.sha // only a player going online gets here with one of those
            save() // the switch: from here on pick() gives the new version
        }
        log("versions: ${m.sha.take(7)} is ready")
        return "ready"
    }

    /**
     * The site serves [live], from the time [at] once that is known, and the player has [has]. The version that waits for the
     * next launch may start only if it is that one or a step on the way to it. Otherwise the site went back from it, and it is
     * dropped. So is the one to go back to, once the site serves the very copy the app came with and that is running.
     */
    @Synchronized private fun withdraw(live: String, has: GameVersion, at: Long = 0) {
        val n = next?.sha?.takeIf { it != live }
        val from = n?.let(::manifest)?.at ?: 0
        val dropNext = n != null && !(has.at < from && from < at)
        val dropGood = good != null && good?.sha != live && has === shipped && live == has.sha
        if (!dropNext && !dropGood) return
        for (gone in listOfNotNull(n.takeIf { dropNext }, good?.sha.takeIf { dropGood })) log("versions: ${gone.take(7)} dropped (the site serves ${live.take(7)})")
        if (dropNext) next = null
        if (dropGood) good = null
        save()
    }

    /** Another edition has other names and pictures: an app never leaves the one it came with, whatever its address serves. */
    private fun sameEdition(m: GameManifest) {
        if (m.edition != edition) throw IOException("the site has another edition of the game (${m.edition.ifEmpty { "the original" }})")
    }

    /**
     * The version that the site keeps for store builds with this race version. It stands beside the usual ones and replaces
     * none of them, so the way back needs no download. The last one stays on the device for the next time.
     */
    private fun bringKept(job: Job, race: String, progress: (Long, Long) -> Unit): String {
        synchronized(this) {
            coming = null
            if (running.race == race) return "current"
            if (pick().race == race) return "ready" // an update that has not loaded yet
            val here = if (shipped.race == race) shipped else kept?.takeIf { it.race == race }?.let { open(it.sha) }
            if (here != null) {
                coming = here
                log("versions: ${here.sha.take(7)}, kept for store builds, is here already")
                return "ready"
            }
        }
        val folder = "v/$race/"
        val text = String(get(job, folder + "bundle.json", GameManifest.MAX_BYTES))
        val m = GameManifest.read(text)
        if (m == null || m.race != race) throw IOException("the site does not keep that version")
        sameEdition(m)
        synchronized(this) {
            if (m.sha in bad) throw IOException("${m.sha.take(7)} does not work on this device")
            if (m.contract > CONTRACT) return "store"
            kept = null // one at a time
        }
        bringFiles(job, m, folder, true, progress)
        synchronized(this) {
            write(File(dir, "${m.sha}.json"), text.toByteArray())
            val got = open(m.sha) ?: throw IOException("not complete after all")
            kept = Visit(m.sha, race)
            save()
            coming = got
        }
        log("versions: ${m.sha.take(7)}, kept for store builds, is ready")
        return "ready"
    }

    /** Fetch every file of [m] that is not here yet from the site's [folder]. */
    private fun bringFiles(job: Job, m: GameManifest, folder: String, online: Boolean, progress: (Long, Long) -> Unit) {
        val rank = { path: String -> if (!MEDIA.containsMatchIn(path)) 0 else if (standIn(path) != null) 2 else 1 }
        val need = m.files.entries.filter { have(it.value) == null && (!online || rank(it.key) < 2) }.sortedBy { rank(it.key) }.distinctBy { it.value.hash }
        val total = need.sumOf { it.value.size.toLong() }
        if (!online && metered && total > METERED_MAX) throw IOException("$total bytes can wait for a connection that is not metered")
        log("versions: ${m.sha.take(7)} on the site, ${need.size} files, $total bytes to fetch")
        synchronized(this) { clean(m) }
        progress(0, total)
        val rest = ConcurrentLinkedQueue(need)
        val bytes = AtomicLong()
        val trouble = AtomicReference<Exception>()
        List(AT_ONCE) {
            thread(isDaemon = true, priority = Thread.MIN_PRIORITY) {
                try {
                    while (trouble.get() == null) {
                        val (path, f) = rest.poll() ?: break
                        bringFile(job, folder + path, f)
                        progress(bytes.addAndGet(f.size.toLong()), total)
                    }
                } catch (e: Exception) { trouble.compareAndSet(null, e) }
            }
        }.forEach { it.join() }
        trouble.get()?.let { throw it }
        if (job.stopped) throw Stopped()
    }

    /** One file, checked, then in place under its hash; tried a few times, because connections drop. */
    private fun bringFile(job: Job, path: String, f: GameFile) {
        for (n in 1..FILE_TRIES) {
            val data = try {
                get(job, "$path?v=${f.hash.take(12)}", f.size).also {
                    if (it.size != f.size || sha256(it) != f.hash) throw IOException("$path is not the file that was promised")
                }
            } catch (e: IOException) {
                if (job.stopped || n == FILE_TRIES) throw e
                Thread.sleep(500L * n)
                continue
            }
            return write(File(dir, "f/${f.hash}"), data)
        }
    }

    /** One file from the site: 200, from the address asked for, and never more than [max] bytes. */
    private fun get(job: Job, path: String, max: Int): ByteArray {
        if (job.stopped) throw Stopped()
        fetch?.let { return it(path, max) { job.stopped } }
        val c = URL("$origin/$path").openConnection() as HttpURLConnection
        job.open += c
        try {
            c.connectTimeout = TIMEOUT_MS
            c.readTimeout = TIMEOUT_MS
            c.useCaches = false
            c.instanceFollowRedirects = false
            if (c.responseCode != 200) throw IOException("$path: HTTP ${c.responseCode}")
            return c.inputStream.use { readAtMost(it, max, path) { job.stopped } }
        } finally {
            job.open -= c
            c.disconnect()
        }
    }

    // ---- the folder -------------------------------------------------------------------------------------------------------

    /** Written whole or not at all. */
    private fun write(to: File, data: ByteArray) {
        to.parentFile?.mkdirs()
        val part = File(to.path + ".part")
        try {
            FileOutputStream(part).use { it.write(data); it.fd.sync() }
            Files.move(part.toPath(), to.toPath(), ATOMIC_MOVE, REPLACE_EXISTING)
        } catch (e: IOException) {
            part.delete()
            throw e
        }
    }

    private fun save() {
        fun one(k: Kept?) = k?.let { JSONObject().put("sha", it.sha).put("tries", it.tries).put("asked", it.asked) } ?: JSONObject.NULL
        val s = JSONObject().put("v", 1).put("shipped", shipped.sha).put("next", one(next)).put("good", one(good))
            .put("kept", kept?.let { JSONObject().put("sha", it.sha).put("race", it.race).put("started", it.started) } ?: JSONObject.NULL).put("bad", JSONArray(bad))
            .put("later", later?.let { JSONObject().put("sha", it.first).put("at", it.second) } ?: JSONObject.NULL)
        try { write(File(dir, "state.json"), s.toString().toByteArray()) } catch (e: IOException) { log("versions: state not written: ${e.message}") }
    }

    /** Remove every file that no version worth keeping uses. */
    private fun clean(coming: GameManifest?) {
        val names = mutableSetOf("state.json", "f")
        val hashes = coming?.files?.values?.mapTo(HashSet()) { it.hash } ?: HashSet()
        for (sha in listOfNotNull(next?.sha, good?.sha, kept?.sha, running.sha.takeIf { running.downloaded })) {
            names += "$sha.json"
            manifest(sha)?.files?.values?.forEach { hashes += it.hash }
        }
        dir.listFiles()?.forEach { if (it.name !in names) it.deleteRecursively() }
        File(dir, "f").listFiles()?.forEach { if (it.name !in hashes) it.delete() }
    }

    companion object {
        /** The newest bridge contract this app speaks. */
        const val CONTRACT = 1
        const val METERED_MAX = 10L shl 20
        /** Starts a version gets to reach the title. */
        const val LAUNCHES = 2
        /** One that used them up is left alone this long, unless a player asks for it. */
        const val LATER_MS = 24 * 3_600_000L
        private const val AT_ONCE = 4
        private const val FILE_TRIES = 3
        private const val TIMEOUT_MS = 30_000
        private val MEDIA = Regex("\\.(webp|png|jpe?g|mp3|ogg|wav)$", RegexOption.IGNORE_CASE)

        /**
         * What `update.get` names: "" for the version the site serves now, the race version of a kept one, or null when it is
         * neither (then nothing is fetched).
         */
        fun keptRace(args: JSONObject): String? {
            if (!args.has("race") && !args.has("at")) return ""
            val race = args.opt("race") as? String ?: return null
            return race.takeIf { GameManifest.RACE.matches(it) && args.opt("at") == "/v/$it/" }
        }

        fun sha256(data: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }

        private fun readAtMost(from: InputStream, max: Int, what: String, stopped: () -> Boolean): ByteArray {
            val out = java.io.ByteArrayOutputStream(minOf(max, 1 shl 16))
            val buf = ByteArray(1 shl 14)
            while (true) {
                if (stopped()) throw Stopped()
                val n = from.read(buf)
                if (n < 0) return out.toByteArray()
                if (out.size() + n > max) throw IOException("$what is too big")
                out.write(buf, 0, n)
            }
        }
    }
}
