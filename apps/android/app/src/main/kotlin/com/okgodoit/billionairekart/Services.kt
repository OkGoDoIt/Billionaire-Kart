package com.okgodoit.billionairekart

import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/** What a build's way of reaching players ([Distribution], one for each flavor) may ask of the app. */
interface DistributionHost {
    /** Nothing may compete with a race. */
    val racing: Boolean
    /** At the title or the main menu, in front: the place for a word about a new version. */
    val onTitle: Boolean
    val metered: Boolean
    /** The game's site. */
    val origin: String
    fun event(name: String, data: JSONObject)
    /** The shell formats the [version] in the game's language. */
    fun offer(version: String, yes: () -> Unit, no: () -> Unit)
    /** A link into the game, as if it had been tapped. */
    fun open(link: String)
    /** On the main thread, unless the app has closed. */
    fun post(fn: () -> Unit)
}

/**
 * A game service: achievements and leaderboards (contract 3.6.12). The page decides everything (src/platform/services.js);
 * this carries it over. Google Play Games goes here, in the Play build only, once there is a Play Console account: it has
 * no ids before that, and nothing in it works without them.
 */
interface GameServices {
    /** `{kind, signedIn, alias}`. */
    fun status(): JSONObject
    fun unlock(id: String)
    fun progress(id: String, percent: Int)
    fun submit(board: String, ms: Long)
    /** [view]: dashboard, achievements, or leaderboard, with a [board] or the whole list. */
    fun show(view: String, board: String?): Boolean

    companion object {
        val CAPS = listOf("services", "services.achievements", "services.leaderboards")
        private val ID = Regex("[a-z0-9_.-]{1,80}")

        /** The page's commands for a service; false when the command is none of them. */
        fun command(service: GameServices, cmd: String, args: JSONObject, reply: (JSONObject) -> Unit): Boolean {
            fun id(name: String) = (args.opt(name) as? String)?.takeIf { ID.matches(it) }
            when (cmd) {
                "services.status" -> reply(service.status())
                "services.show" -> reply(JSONObject().put("shown", service.show(args.optString("view").ifEmpty { args.optString("what", "dashboard") }, id("board"))))
                "achievement.unlock" -> id("id")?.let(service::unlock)
                "achievement.progress" -> id("id")?.let { service.progress(it, args.optInt("percent").coerceIn(0, 100)) }
                "leaderboard.submit" -> id("board")?.let { b -> (args.opt("value") as? Number)?.toLong()?.takeIf { it in 1..3_600_000 }?.let { service.submit(b, it) } }
                else -> return false
            }
            return true
        }
    }
}

/** A pretend service with a signed-in player, for development (`--ez bkFakePlayGames true`): it keeps a log and sends nothing. */
class FakeGameServices : GameServices {
    val log = JSONArray()
    private fun note(what: String) { log.put(what); Log.i("BKServices", what) }
    override fun status(): JSONObject = JSONObject().put("kind", "playgames").put("signedIn", true).put("alias", "Test Player")
    override fun unlock(id: String) = note("unlock $id")
    override fun progress(id: String, percent: Int) = note("progress $id $percent")
    override fun submit(board: String, ms: Long) = note("submit $board $ms")
    override fun show(view: String, board: String?): Boolean { note("show $view ${board ?: ""}".trim()); return true }
}

/**
 * The store's own pieces: an update without leaving the game, a word of praise asked for at a good moment, and the link
 * that a player followed through the store (a friend's room). All of them need an app that Google Play installed.
 */
interface StorePieces {
    /** Optional QR scanner supplied by the store's system services. Checking never launches it. */
    interface Scanner {
        fun available(done: (Boolean) -> Unit)
        fun scan(done: (JSONObject) -> Unit)
    }

    /** A newer version is in the store: [ready] runs with its name when it has been fetched and wants a restart. */
    fun update(ready: (String) -> Unit)
    fun finishUpdate()
    /** The store decides by itself whether the player sees anything. */
    fun askReview()
    /** What the store's address carried (`&referrer=`), once after the first install; null: nothing. */
    fun referrer(got: (String?) -> Unit)

    companion object {
        /** A referrer is `room=BCDF`, and nothing else is taken from one. */
        fun link(referrer: String?, origin: String): String? =
            Regex("(?:^|&)room=([A-Z]{4})(?:&|$)").find(referrer ?: "")?.groupValues?.get(1)?.takeIf { Room.CODE.matches(it) }?.let { "$origin/r/$it" }
    }
}

/** A pretend store (`--ez bkFakePlayGames true`): it was reached from [room]'s invitation, and has a newer version. */
class FakeStorePieces(private val room: String?) : StorePieces {
    private fun note(what: String) { Log.i("BKServices", "store: $what") }
    override fun update(ready: (String) -> Unit) { note("update fetched"); ready("9.9.9") }
    override fun finishUpdate() = note("restart into the update")
    override fun askReview() = note("ask for a review")
    override fun referrer(got: (String?) -> Unit) = got(room?.let { "utm_source=share&room=$it" })
}
