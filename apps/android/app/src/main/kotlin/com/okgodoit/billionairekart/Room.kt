package com.okgodoit.billionairekart

import org.json.JSONObject

/** The online room the player is in, as the page (`room.state`) or the server (GET /api/rooms/news) tells of it. */
data class Room(
    val code: String, val public: Boolean, val members: Int, val phase: String,
    /** The last player who came in, as the others see them; null: nobody yet, or no name was typed. */
    val joined: String?,
    /** How many have come in so far; only the server counts them, so null from a page. */
    val count: Int?,
    /** How long the server keeps this player's seat while they are away, ms. */
    val holdMs: Long,
) {
    /** What happened to a room while nobody was looking. */
    sealed class News {
        /** [name]: null when they typed none. */
        data class Joined(val name: String?) : News()
        data object Starting : News()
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
            val last = o.optJSONObject("last")
            return was.copy(members = o.optInt("members", was.members), phase = (o.opt("phase") as? String)?.takeIf { it in PHASES } ?: was.phase,
                joined = last?.text("name"), count = last?.optInt("n"))
        }

        /** The game link back into a room: an app that still has the room stays where it is, a new one goes in again. */
        fun back(code: String) = "?go=online&room=$code"
    }
}
