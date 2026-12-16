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
    /** How the run before stood when it was last heard of ("active", "inactive", "background"), and the newest exit it had read. */
    val lastState: String?
    private var exitsSeen: Long

    init {
        val saved = read(file)
        sharing = saved?.optBoolean("sharing", true) ?: true
        saved?.optJSONArray("list")?.let { a -> for (i in 0 until a.length()) a.optJSONObject(i)?.let(list::add) }
        val before = read(run)
        lastState = before?.optString("state")?.ifEmpty { null }
        exitsSeen = before?.optLong("exits") ?: 0
        lastTrail = try { trailFile.readText().ifEmpty { null } } catch (_: Exception) { null }
    }

    private fun read(f: File) = try { JSONObject(f.readText()) } catch (_: Exception) { null }
    private fun write(f: File, text: String) = disk {
        try {
            f.parentFile?.mkdirs()
            val part = File(f.path + ".new")
            part.writeText(text)
            if (!part.renameTo(f)) f.writeText(text)
        } catch (e: Exception) { log("could not write ${f.name}: ${e.message}") }
    }

    fun pending(): JSONArray = JSONArray().also { a -> list.forEach(a::put) }

    /** Written down at each change: the next launch reads what the last one was. */
    fun state(state: String) = write(run, JSONObject().put("state", state).put("at", now()).put("exits", exitsSeen).toString())

    /** The run before this one: by what Android recorded of it ([exit]; its time must be later than the last one read), or, on
     *  an Android that records nothing, by how it stood when it was last heard of. */
    fun lookBack(exit: Exits.End?, recorded: Boolean) {
        if (exit != null && exit.at > exitsSeen) {
            exitsSeen = exit.at
            val d = JSONObject().put("by", "app").put("reason", exit.reason).put("away", exit.away)
            if (!exit.away) d.put("sure", exit.sure)
            exit.details.forEach { (k, v) -> d.put(k, v) }
            note("page_ended", d, exit.at)
        } else if (!recorded && lastState != null) {
            note("page_ended", JSONObject().put("by", "app").put("away", lastState != "active").put("sure", "likely"), null)
        }
    }

    fun note(kind: String, details: JSONObject = JSONObject(), at: Long? = now(), id: String = UUID.randomUUID().toString()) {
        if (!sharing || list.any { it.optString("id") == id }) return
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
        if (trail.isNotEmpty()) lastTrail = trail
        note("page_ended", details.put("by", "render_process"))
    }

    /** The app itself is going down with [e]: written before it is gone, on the thread that fails. */
    fun crashing(e: Throwable) {
        if (!sharing) return
        val text = e.stackTraceToString().take(STACK)
        list.add(JSONObject().put("id", UUID.randomUUID().toString()).put("kind", "app_crash").put("at", now()).put("message", e.toString().take(300)).put("stack", text)
            .put("top", e.stackTrace.firstOrNull { it.className.startsWith("com.okgodoit") }?.let { "${it.className}.${it.methodName}" } ?: e.stackTrace.firstOrNull()?.let { "${it.className}.${it.methodName}" }))
        try { file.writeText(saved()) } catch (_: Exception) { }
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

    private fun taken(ids: List<String>) {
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

    private fun share(on: Boolean) {
        if (on == sharing) return
        sharing = on
        if (!on) {
            list.clear()
            keepTrail("")
        }
        save()
        onChange()
    }

    /** Give a page its time to take them; then they go from here. */
    fun giveTime() {
        waiting?.invoke()
        waiting = if (list.isEmpty()) null else after(PATIENCE_MS) { waiting = null; send() }
    }

    /** Now: no page is coming any more. */
    fun send() {
        if (!sharing || sending || list.isEmpty()) return
        val ids = list.map { it.optString("id") }
        val sent = now()
        val events = JSONArray()
        for (p in list) {
            if (p.optBoolean("away")) continue
            val d = JSONObject(p.toString())
            d.remove("id")
            val ended = p.optString("kind") == "page_ended"
            if (ended) {
                d.remove("kind")
                if (!d.has("sure")) d.put("sure", "certain")
                d.put("doing", "starting") // no page has come up since to tell of more
            }
            events.put(JSONObject().put("id", p.optString("id")).put("n", if (ended) "crash" else "app_problem").put("t", p.optLong("at", sent)).put("p", d))
        }
        if (events.length() == 0) return taken(ids)
        sending = true
        post(JSONObject().put("sent", sent).put("app", facts()).put("list", events).toString()) { status ->
            sending = false
            log("sent ${events.length()} without a page ($status)")
            if (status in 200..299 || status == 400 || status == 413) taken(ids) // else they stay for the next launch
        }
    }

    companion object {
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
        return lines.drop(from + 1).takeWhile { it.isNotBlank() }.filter { it.trim().let { l -> l.startsWith("at ") || l.startsWith("#") || l.startsWith("native:") || l.startsWith("- waiting") } }.take(30).joinToString("\n") { it.trim() }
    }
}
