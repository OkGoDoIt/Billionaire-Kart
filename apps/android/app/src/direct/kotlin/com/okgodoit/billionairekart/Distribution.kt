package com.okgodoit.billionairekart

import androidx.activity.ComponentActivity
import org.json.JSONObject

/** The build to download from the website: no store stands behind it, so it looks for a newer one itself ([AppUpdate]). */
class Distribution(activity: ComponentActivity, host: DistributionHost) {
    private val update = AppUpdate(activity, host)
    val scanner: StorePieces.Scanner? = null

    val caps: List<String> get() = emptyList()
    /** The page came to another screen. */
    fun screen() = update.look()
    /** The site has a game that only a newer app can run. */
    fun needed() = update.look(asked = true)
    /** The app left the screen. */
    fun left() = update.left()
    fun command(cmd: String, args: JSONObject, reply: (JSONObject) -> Unit) = false
    fun close() = update.close()
}
