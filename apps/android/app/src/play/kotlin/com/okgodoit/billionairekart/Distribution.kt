package com.okgodoit.billionairekart

import android.content.Context
import androidx.activity.ComponentActivity
import org.json.JSONObject

/**
 * The build for Google Play: the store updates it, so it never updates itself, neither the app nor the game in it.
 * Google's libraries belong in this flavor only (`playImplementation`), behind [GameServices] and [StorePieces]. They need
 * the ids of a Play Console account, and an app that Google Play installed; until then a debug build has stand-ins, and a
 * release build offers nothing.
 */
class Distribution(private val activity: ComponentActivity, private val host: DistributionHost) {
    private val pretend = BuildConfig.DEBUG && activity.intent.getBooleanExtra("bkFakePlayGames", false)
    private val services: GameServices? = if (pretend) FakeGameServices() else null
    private val pieces: StorePieces? = if (pretend) FakeStorePieces(activity.intent.getStringExtra("bkFakeReferrerRoom")) else null
    private val prefs = activity.getSharedPreferences("store", Context.MODE_PRIVATE)
    private var asked = false
    private var fetched: String? = null

    init {
        // a friend's room, kept through the install
        if (pieces != null && !prefs.getBoolean("referrer", false)) pieces.referrer { text ->
            prefs.edit().putBoolean("referrer", true).apply()
            StorePieces.link(text, host.origin)?.let { link -> host.post { host.open(link) } }
        }
    }

    val caps: List<String> get() = (if (services != null) GameServices.CAPS else emptyList()) + (if (pieces != null) listOf("review") else emptyList())

    /** The page came to another screen. */
    fun screen() {
        if (pieces == null || !host.onTitle) return
        if (!asked) { asked = true; pieces.update { version -> host.post { fetched = version; offer() } } } else offer()
    }

    private fun offer() {
        val version = fetched ?: return
        if (!host.onTitle) return
        fetched = null // once for each launch
        host.offer(activity.getString(R.string.app_new_line, version), yes = { pieces?.finishUpdate() }, no = {})
    }

    /** The site has a game that only a newer app can run. */
    fun needed() {}
    /** The app left the screen. */
    fun left(inRoom: Boolean) {}

    fun command(cmd: String, args: JSONObject, reply: (JSONObject) -> Unit): Boolean {
        if (cmd == "app.askReview" && pieces != null) { if (!host.racing) pieces.askReview(); return true }
        return services != null && GameServices.command(services, cmd, args, reply)
    }
    fun close() {}
}
