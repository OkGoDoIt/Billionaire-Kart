package com.okgodoit.billionairekart

import androidx.activity.ComponentActivity
import org.json.JSONObject

/**
 * The build for Google Play: the store updates it, so it never updates itself, neither the app nor the game in it.
 * Google's libraries belong in this flavor only (`playImplementation`), behind [GameServices] and [StorePieces]. They need
 * the ids of a Play Console account; until then a debug build has a stand-in, and a release build offers nothing.
 */
class Distribution(activity: ComponentActivity, private val host: DistributionHost) {
    private val services: GameServices? =
        if (BuildConfig.DEBUG && activity.intent.getBooleanExtra("bkFakePlayGames", false)) FakeGameServices() else null

    val caps: List<String> get() = if (services != null) GameServices.CAPS else emptyList()
    /** The page came to another screen. */
    fun screen() {}
    /** The site has a game that only a newer app can run. */
    fun needed() {}
    /** The app left the screen. */
    fun left(inRoom: Boolean) {}
    fun command(cmd: String, args: JSONObject, reply: (JSONObject) -> Unit) = services != null && GameServices.command(services, cmd, args, reply)
    fun close() {}
}
