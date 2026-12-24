package com.okgodoit.billionairekart

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * What went wrong outside the page, kept on disk until it has reached the server (docs/problems.md, "From the apps"): how
 * the page's renderer ended, every reload the app decided on, a start that failed, a crash of the app itself, and how the
 * run before this one ended ([Exits]).
 *
 * The next page gets the list at its first line (BKShell.problems), sends it with the play statistics, and answers
 * `problems.taken`. What no page has taken after [PATIENCE_MS], because none came up, goes from here. The player's switch
 * for statistics holds: the page says `problems.sharing`, and while it is off nothing is kept and nothing is sent. It also
 * keeps a copy of the page's own trail (src/core/flight.js): the WebView writes localStorage to the disk seconds later, so
 * a trail that is only there is lost with the app.
 *
 * Called on the main thread. Plain Kotlin with the Android parts passed in, so the JVM tests drive it.
 */
class ProblemLog(
    dir: File,
    /** Runs one thing after another, off the main thread. */
    private val disk: (() -> Unit) -> Unit,
    private val after: (Long, () -> Unit) -> (() -> Unit),
    /** Posts this text to the server and answers with the HTTP status on the main thread; 0 when nothing came back. */
    private val post: (String, (Int) -> Unit) -> Unit,
    /** What this app is, for a report that goes without a page. */
    private val facts: () -> JSONObject,
    private val now: () -> Long = System::currentTimeMillis,
    private val log: (String) -> Unit = {},
) {
    private val file = File(dir, "problems.json")
    private val run = File(dir, "run.json")
    private val trailFile = File(dir, "trail.txt")
    var sharing = true
        private set
    /** The oldest first: { id, kind, at?, … }. */
    private val list = ArrayList<JSONObject>()
    private var trail = ""
    /** The trail of a page that did not end as it should, for the next page. */
    var lastTrail: String? = null
        private set
    /** What BKShell carries of this has changed. */
    var onChange: () -> Unit = {}
    private var waiting: (() -> Unit)? = null
    private var sending = false
    @Volatile private var dying = false
    /** How the run before stood when it was last heard of ("active", "inactive", "background", or [RESTARTING]), and the newest exit it had read. */
    val lastState: String?
    private var exitsSeen: Long

    init {
        val saved = read(file)
        sharing = saved?.optBoolean("sharing", true) ?: true
        if (sharing) saved?.optJSONArray("list")?.let { a -> for (i in 0 until a.length()) a.optJSONObject(i)?.let(list::add) }
        val before = read(run)
        lastState = before?.optString("state")?.ifEmpty { null }
        exitsSeen = before?.optLong("exits") ?: 0
        if (sharing) lastTrail = try { trailFile.readText().ifEmpty { null } } catch (_: Exception) { null }
    }

    private fun read(f: File) = try { JSONObject(f.readText()) } catch (_: Exception) { null }
    private fun write(f: File, text: String) = disk { synchronized(f) {
        if (!dying || f != file) persist(f, text)
    } }
    private fun persist(f: File, text: String) {
        try {
            f.parentFile?.mkdirs()
            val part = File(f.path + ".new")
            part.writeText(text)
            if (!part.renameTo(f)) f.writeText(text)
        } catch (e: Exception) { log("could not write ${f.name}") }
    }

    fun pending(): JSONArray = JSONArray().also { a -> list.forEach(a::put) }

    /** Written down at each change: the next launch reads what the last one was. */
    fun state(state: String) {
        if (leaving) return
        if (sharing) write(run, JSONObject().put("state", state).put("at", now()).put("exits", exitsSeen).toString())
    }

    private var leaving = false

    /** The app is about to end its own process and start again. Whatever happens on the way out, that end is no crash. */
    fun restarting() {
        state(RESTARTING)
        leaving = true
    }

    /** The run before this one: by what Android recorded of it ([exit]; its time must be later than the last one read), or, on
     *  an Android that records nothing, by how it stood when it was last heard of. */
    fun lookBack(exit: Exits.End?, recorded: Boolean): Boolean {
        if (lastState == RESTARTING) { // no crash, whatever Android calls it, and it may write that down only later
            exitsSeen = now()
            note("page_ended", JSONObject().put("by", "app").put("reason", "normal").put("away", true), exitsSeen)
            return false
        }
        if (exit != null && exit.at > exitsSeen) {
            exitsSeen = exit.at
            val d = JSONObject().put("by", "app").put("reason", exit.reason).put("away", exit.away)
            if (!exit.away) d.put("sure", exit.sure)
            d.put("app_mb", exit.details["app_mb"] as? Number)
            note("page_ended", d, exit.at)
            return sharing
        } else if (!recorded && lastState != null) {
            note("page_ended", JSONObject().put("by", "app").put("away", lastState != "active").put("sure", "likely"), null)
        }
        return false
    }

    /** Pin the facts of this failure before another page, or even another version, takes over. No visit, link, or input. */
    private fun describe(p: JSONObject, text: String?) {
        val t = try { text?.let { JSONObject(it) } } catch (_: Exception) { null }
        val v = t?.optJSONObject("v")
        val app = facts()
        val build = listOf(v?.optString("build"), p.optString("ran"), app.optString("build")).firstOrNull { it != null && SHA.matches(it) }
        p.put("build", build)
        p.put("app_version", v?.optString("app_version")?.takeIf { VERSION.matches(it) } ?: app.optString("version").ifEmpty { null })
        if (t == null) return
        val doing = t.optString("doing")
        if (doing in listOf("starting", "title", "menu", "online", "building", "grid", "racing", "results")) p.put("doing", doing)
        if (doing != "menu") p.put("track", t.optString("track").takeIf { TRACK.matches(it) })
        p.put("step", t.optString("step").takeIf { it in listOf("track", "scenery", "karts", "shaders") })
        if (t.optBoolean("online")) p.put("online", true)
        for (key in listOf("mem", "most")) t.optJSONObject(key)?.let { m ->
            val safe = JSONObject()
            for (n in listOf("geometries", "textures", "shaders", "heap")) safe.put(n, m.opt(n) as? Number)
            p.put(key, safe)
        }
    }

    @Synchronized fun note(kind: String, details: JSONObject = JSONObject(), at: Long? = now(), id: String = UUID.randomUUID().toString()) {
        if (!sharing || list.any { it.optString("id") == id }) return
        if (kind == "start_failed" || kind == "reloaded" || kind == "stopped") {
            val message = details.optString("message")
            details.put("message", when {
                message in listOf("no app.boot in 10 s", "no app.ready in 60 s", "renderer gone", "the page kept ending", "the page keeps crashing") -> message
                message.startsWith("app.bootFailed module") -> "Module failed"
                message.startsWith("main frame failed") -> "Main frame failed"
                kind == "start_failed" -> "Game failed to start"
                else -> null
            })
        }
        describe(details, if (kind == "page_ended") lastTrail else null)
        details.put("kind", kind).put("id", id)
        if (at != null) details.put("at", at)
        list.add(details)
        while (list.size > MOST) list.removeAt(0)
        log("$kind ${details.optString("message").ifEmpty { details.optString("by") }}")
        save()
        onChange()
        giveTime()
    }

    /** The page's renderer ended. `away` in [details]: nobody could see it. */
    fun pageEnded(details: JSONObject) {
        if (details.optString("screen") !in listOf("race", "main", "title", "online", "results")) details.remove("screen")
        lastTrail = trail.ifEmpty { null }
        trail = ""
        note("page_ended", details.put("by", "render_process"))
    }

    /** The app itself is going down with [e]: written before it is gone, on the thread that fails. */
    @Synchronized fun crashing(e: Throwable) {
        if (!sharing) return
        // Do not use Throwable.toString(), stackTraceToString(), or source paths. They can include user input.
        val frames = e.stackTrace.filter { it.className.startsWith("com.okgodoit.") || it.className.startsWith("android.") ||
            it.className.startsWith("java.") || it.className.startsWith("kotlin.") }.take(30)
        val text = frames.joinToString("\n") { "${it.className}.${it.methodName}:${it.lineNumber}" }
        val top = frames.firstOrNull { it.className.startsWith("com.okgodoit.") } ?: frames.firstOrNull()
        val p = JSONObject().put("id", UUID.randomUUID().toString()).put("kind", "app_crash").put("at", now())
            .put("message", e.javaClass.simpleName).put("stack", text.take(STACK)).put("top", top?.let { "${it.className}.${it.methodName}" })
        describe(p, trail)
        list.add(p)
        while (list.size > MOST) list.removeAt(0)
        // A queued save must not replace this last synchronous write after the crash.
        dying = true
        synchronized(file) { persist(file, saved()) }
    }

    private fun saved() = JSONObject().put("sharing", sharing).put("list", pending()).toString()
    private fun save() = write(file, saved())

    /** One of the page's words about the list; false for any other command. */
    fun onCommand(cmd: String, args: JSONObject): Boolean {
        when (cmd) {
            "problems.taken" -> {
                val ids = args.optJSONArray("ids") ?: return true
                taken((0 until ids.length()).map { ids.optString(it) })
            }
            "problems.trail" -> (args.opt("text") as? String)?.let(::keepTrail)
            "problems.sharing" -> share(args.opt("on") as? Boolean ?: return true)
            else -> return false
        }
        return true
    }

    @Synchronized private fun taken(ids: List<String>) {
        if (!list.removeAll { it.optString("id") in ids }) return
        save()
        onChange()
    }

    private fun keepTrail(text: String) {
        if (text.length > TRAIL || (!sharing && text.isNotEmpty())) return
        trail = text
        write(trailFile, text)
        if (lastTrail != null) {
            lastTrail = null
            onChange()
        }
    }

    @Synchronized private fun share(on: Boolean) {
        if (on == sharing) return
        sharing = on
        if (!on) {
            list.clear()
            keepTrail("")
            waiting?.invoke()
            waiting = null
            write(run, "{}")
        } else state("active")
        save()
        onChange()
    }

    /** Give a page its time to take them; then they go from here. */
    fun giveTime() {
        if (sharing && waiting == null && list.isNotEmpty()) waiting = after(PATIENCE_MS) { waiting = null; send() }
    }

    /** One bounded request per record. Only a successful response covers its id, never the rest of the queue. */
    fun send() {
        if (!sharing || sending || list.isEmpty()) return
        sending = true
        val due = list.toList().iterator()
        fun next() {
            while (sharing && due.hasNext()) {
                val p = due.next()
                val id = p.getString("id")
                if (!list.contains(p)) continue
                if (p.optBoolean("away")) { taken(listOf(id)); continue }
                val sent = now()
                val d = JSONObject(p.toString())
                d.remove("id")
                val ended = p.optString("kind") == "page_ended"
                if (ended) {
                    d.remove("kind")
                    if (!d.has("sure")) d.put("sure", "certain")
                    if (!d.has("doing")) d.put("doing", "starting")
                }
                val app = facts()
                if (p.has("build")) app.put("build", p.getString("build"))
                if (p.has("app_version")) app.put("version", p.getString("app_version"))
                val event = JSONObject().put("id", id).put("n", if (ended) "crash" else "app_problem").put("t", p.optLong("at", sent)).put("p", d)
                val body = JSONObject().put("sent", sent).put("app", app).put("list", JSONArray().put(event))
                post(body.toString()) { status ->
                    if (status in 200..299) taken(listOf(id))
                    if (status == 0 || status == 429 || status >= 500) { sending = false; giveTime() }
                    else next()
                }
                return
            }
            sending = false
            giveTime()
        }
        next()
    }

    companion object {
        private val SHA = Regex("[a-f0-9]{7,64}")
        private val TRACK = Regex("[a-z][a-z0-9_-]{0,63}")
        private val VERSION = Regex("""\d+(?:\.\d+){1,3}""")
        private const val RESTARTING = "restarting"
        const val MOST = 20
        const val PATIENCE_MS = 45_000L
        const val TRAIL = 32_768
        const val STACK = 4_000
    }
}

/** What Android 11 and later record of how the app's process ended (ApplicationExitInfo). */
object Exits {
    /** [away]: nobody was looking, or it ended as it should. */
    data class End(val at: Long, val reason: String, val sure: String, val away: Boolean, val details: Map<String, Any>)

    /** Android's reasons by number (they are plain constants), and whether the app was in front of the player. */
    fun read(at: Long, reason: Int, status: Int, visible: Boolean, details: Map<String, Any>): End {
        fun end(word: String, sure: String, away: Boolean = false) = End(at, word, sure, away, details)
        return when (reason) {
            4 -> end("crash", "certain")
            5 -> end("native crash", "certain")
            6 -> end("not responding", "certain")
            7 -> end("could not start", "certain")
            3 -> end("memory", "certain", !visible)
            9 -> end("used too much", "certain", !visible)
            2 -> end("signal $status", "likely", !visible) // ended from outside: on many phones, the maker's own way of taking memory back
            else -> end("normal", "certain", true) // closed by the player or the app, updated, its permissions changed
        }
    }

    /** The part of a trace that says where the app stood: its main thread, or the thread that crashed, 30 lines at most. */
    fun stack(trace: String): String {
        val lines = trace.lines()
        val from = lines.indexOfFirst { it.startsWith("\"main\"") || it.trim().startsWith("backtrace:") }.takeIf { it >= 0 } ?: 0
        return lines.drop(from + 1).asSequence().takeWhile { it.isNotBlank() }.mapNotNull { line ->
            val frame = line.trim()
            if (JAVA.matches(frame)) frame else NATIVE.matchEntire(frame)?.let { "${it.groupValues[1]} ${it.groupValues[2]}" }
        }.take(30).joinToString("\n").take(ProblemLog.STACK)
    }

    private val JAVA = Regex("""at (?:java|android|com\.okgodoit|kotlin)\.[\w.$]+\((?:Native [Mm]ethod|Unknown Source|[\w$-]+\.(?:java|kt):\d+)\)""")
    private val NATIVE = Regex("""(?:native: )?(#\d+ pc [a-fA-F0-9]+)\s+(?:\S*/)?(lib[\w.-]+\.so)(?:\s.*)?""")
}
