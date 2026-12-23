package com.okgodoit.billionairekart

import android.content.Context
import android.os.Build
import android.provider.Settings
import org.json.JSONObject

/** A first name for the local list in Change name. Only a player choosing it can put it in the field.
 * The boot snapshot, pad pairing, and public rooms never need the device name. */
object PlayerName {
    const val MAX = 16
    private const val WORD = """\p{L}[\p{L}\p{M}]*(?:[-'’ʼ]\p{L}[\p{L}\p{M}]*)*"""
    private val OWNER = Regex("""^($WORD)(?: $WORD)?['’ʼ]s?\s+\S.*$""")
    /** Words in front of 's that are nobody's name. */
    private val NOBODY = setOf("the", "my", "our", "kid", "kids", "child", "children", "family", "android", "google", "samsung", "owner", "user", "guest", "office", "work", "home", "school")

    fun from(device: String?): String? {
        val first = OWNER.find(device?.trim() ?: return null)?.groupValues?.get(1) ?: return null
        return first.takeIf { it.length in 2..MAX && it.lowercase() !in NOBODY }
    }

    fun device(context: Context): String? =
        Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)?.takeIf { it != Build.MODEL }

    /** The page's screens with a name to type (`app.state`): its own, and until 18 December 2026 the player's row in the room,
        which older copies of the game still have. */
    val SCREENS = setOf("privateName", "onlineRoom")

    /** An unavailable name is a successful empty answer. An ineligible request never reads the setting. */
    fun offer(form: String, screen: String?, active: Boolean, read: () -> String?): JSONObject? {
        if (!active || form == "tv" || screen !in SCREENS) return null
        val name = try { from(read()) } catch (e: Exception) { null }
        return JSONObject().put("name", name ?: JSONObject.NULL)
    }
}
