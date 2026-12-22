package com.okgodoit.billionairekart

import org.json.JSONObject

/** The online room the player is in, as the page (`room.state`) or the server (GET /api/rooms/news) tells of it. */
data class Room(
    val code: String, val public: Boolean, val members: Int, val phase: String,
    /** The last player who came in, as the others see them; null: nobody yet, or no name was typed. */
    val joined: String?,
    /** How many have come in so far; only the server counts them, so null from a page. */
    val count: Int?,
    /** How long the server keeps this player's seat while they are away, ms. 0: nobody is there and nobody was invited. */
    val holdMs: Long,
) {
    /** Worth a word outside the game? A room that only the Players screen opened is not: there is nothing to come back to. */
    val calls get() = !public && holdMs > 0

    /** What happened to a room while nobody was looking. */
    sealed class News {
        /** [name]: null when they typed none. */
        data class Joined(val name: String?) : News()
        data object Starting : News()
    }

    /** A saved seat can survive the app's process, but never its deadline or a change of server. */
    data class Seat(val code: String, val until: Long, val origin: String?) {
        fun valid(server: String, now: Long) =
            origin == server && CODE.matches(code) && until > now && until <= now + HOLD_MAX_MS

        /** A link tapped while the game started always wins over an interrupted invitation. */
        fun launch(server: String, now: Long, link: String?): String? =
            link ?: if (valid(server, now)) server + "/" + back(code) else null
    }

    /** What is new since [before], the most pressing first; null when it is nothing to call a player back for. */
    fun newsSince(before: Room): News? = when {
        code != before.code || public -> null
        phase in STARTED && before.phase !in STARTED -> News.Starting
        members > before.members || (count != null && before.count != null && count > before.count) ||
            (count == null && joined != null && joined != before.joined) -> News.Joined(joined)
        else -> null
    }

    companion object {
        val CODE = Regex("[BCDFGHJKLMNPQRSTVWXZ]{4}")
        private val PHASES = setOf("lobby", "track", "racing", "results")
        private val STARTED = setOf("track", "racing")
        private const val HOLD_MAX_MS = 24 * 3_600_000L

        private fun JSONObject.text(name: String) = (opt(name) as? String)?.filter { it >= ' ' }?.trim()?.take(40)?.ifEmpty { null }

        /** The notice's `room`, or null when there is none or it is not one. */
        fun of(o: JSONObject?): Room? {
            val code = (o?.opt("code") as? String)?.takeIf { CODE.matches(it) } ?: return null
            return Room(code, o.optBoolean("public"), o.optInt("members").coerceIn(0, 99), (o.opt("phase") as? String)?.takeIf { it in PHASES } ?: "lobby",
                o.text("joined"), null, o.optLong("holdMs").coerceIn(0, HOLD_MAX_MS))
        }

        /** The server's answer about the room [was]; null when it has closed. */
        fun ofNews(o: JSONObject, was: Room): Room? {
            if (o.optBoolean("gone")) return null
            // A restart can ask us to try again without a snapshot. No guests have left or rejoined.
            if (o.optBoolean("again") && o.optString("phase") !in PHASES) return was
            val last = o.optJSONObject("last")
            return was.copy(members = o.optInt("members", was.members), phase = (o.opt("phase") as? String)?.takeIf { it in PHASES } ?: was.phase,
                joined = last?.text("name"), count = last?.optInt("n"))
        }

        /** The game link back into a room: an app that still has the room stays where it is, a new one goes in again. */
        fun back(code: String) = "?go=online&room=$code"
    }
}
