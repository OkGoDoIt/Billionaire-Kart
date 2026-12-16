package com.okgodoit.billionairekart

import android.content.Context
import android.os.Build
import android.provider.Settings

/**
 * `BKShell.suggestedName`: what friends may call this player in a room, until they type something else.
 * Android tells an app its owner's name only with the contacts permission, and nobody should be asked for that. Many
 * phones are called after their owner, though ("Sam's Galaxy S24"), and that name may be read freely. A device called
 * only by its model gives nothing.
 */
object PlayerName {
    const val MAX = 16
    private val OWNER = Regex("^(\\p{L}[\\p{L}\\p{M}.-]*(?: \\p{L}[\\p{L}\\p{M}.-]*)?)['’ʼ]s?\\s+\\S.*$")
    /** Words in front of 's that are nobody's name. */
    private val NOBODY = setOf("the", "my", "our", "kid", "kids", "child", "children", "family", "android", "google", "samsung", "owner", "user", "guest", "office", "work", "home", "school")

    fun from(device: String?): String? {
        val name = OWNER.find(device?.trim() ?: return null)?.groupValues?.get(1) ?: return null
        val first = name.substringBefore(' ')
        return first.takeIf { it.length in 2..MAX && it.lowercase() !in NOBODY }
    }

    fun suggested(context: Context): String? = try {
        from(Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)?.takeIf { it != Build.MODEL })
    } catch (e: Exception) { null }
}
