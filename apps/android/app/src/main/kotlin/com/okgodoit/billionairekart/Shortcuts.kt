package com.okgodoit.billionairekart

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.util.Log
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import org.json.JSONObject

/**
 * The menu under the app's icon (a long press), and a track on the home screen.
 * Two entries are fixed (res/xml/shortcuts.xml): Race with Friends and Quick Race. The rest follow what can be gone on
 * with, as the page says in `shortcuts.state`: back to the room, the cup that was left half way, and the last Time Trial.
 * Launchers show four in all, so two of those, in that order. Each one is an ordinary link into the game.
 */
class Shortcuts(private val context: Context, private val file: (String) -> ByteArray?) {

    /** One entry: a stable id, what it says, and the link behind it. */
    data class Item(val id: String, val label: String, val long: String, val query: String, val icon: Int)

    private var shown: List<Item>? = null

    fun set(state: JSONObject) {
        val items = items(state, object : Words {
            override fun room(title: String) = context.getString(R.string.shortcut_room) to context.getString(R.string.shortcut_room_long, title)
            override fun cup(title: String, race: Int, races: Int) = context.getString(R.string.shortcut_cup) to context.getString(R.string.shortcut_cup_long, title, race, races)
            override fun trial(name: String, best: String?) = name to (if (best == null) context.getString(R.string.shortcut_trial, name) else context.getString(R.string.shortcut_trial_best, name, best))
        })
        if (items == shown) return
        shown = items
        try {
            ShortcutManagerCompat.setDynamicShortcuts(context, items.mapIndexed { i, it ->
                ShortcutInfoCompat.Builder(context, it.id).setShortLabel(it.label).setLongLabel(it.long).setRank(i)
                    .setIcon(IconCompat.createWithResource(context, it.icon)).setIntent(link(it.query)).build()
            })
            Log.i(TAG, "shortcuts: ${items.joinToString { it.id }.ifEmpty { "none" }}")
        } catch (e: Exception) { Log.w(TAG, "shortcuts: ${e.message}") } // too often (a limit while in the background), or a launcher without them
    }

    val canPin get() = ShortcutManagerCompat.isRequestPinShortcutSupported(context)

    /** `shortcut.pin {track, name}`: the system asks the player, with the track's own picture. False: it cannot be done. */
    fun pin(track: String, name: String): Boolean {
        if (!TRACK.matches(track) || name.isBlank() || !canPin) return false
        val art = file("assets/tracks/$track.webp")?.let { try { BitmapFactory.decodeByteArray(it, 0, it.size) } catch (e: Exception) { null } }
        val icon = if (art != null) IconCompat.createWithAdaptiveBitmap(square(art)) else IconCompat.createWithResource(context, R.mipmap.ic_launcher)
        return try {
            ShortcutManagerCompat.requestPinShortcut(context, ShortcutInfoCompat.Builder(context, "track-$track")
                .setShortLabel(name.take(40)).setIcon(icon).setIntent(Intent(Intent.ACTION_VIEW, Uri.parse("bkart://open/t/$track/"), context, MainActivity::class.java)).build(), null)
        } catch (e: Exception) { Log.w(TAG, "shortcuts: not pinned: ${e.message}"); false }
    }

    /** The middle of the picture, at the size of an adaptive icon, whose outer sixth the launcher cuts away. */
    private fun square(art: Bitmap): Bitmap {
        val size = (108 * context.resources.displayMetrics.density).toInt().coerceIn(108, 432)
        val side = minOf(art.width, art.height)
        val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val x = (art.width - side) / 2; val y = (art.height - side) / 2
        Canvas(out).drawBitmap(art, Rect(x, y, x + side, y + side), Rect(0, 0, size, size), Paint(Paint.FILTER_BITMAP_FLAG))
        return out
    }

    private fun link(query: String) = Intent(Intent.ACTION_VIEW, Uri.parse("bkart://open/$query"), context, MainActivity::class.java)

    interface Words {
        fun room(title: String): Pair<String, String>
        fun cup(title: String, race: Int, races: Int): Pair<String, String>
        fun trial(name: String, best: String?): Pair<String, String>
    }

    companion object {
        private const val TAG = "BKShell"
        const val MAX = 2
        private val TRACK = Regex("[a-z0-9-]{1,60}")

        private fun JSONObject.text(name: String, max: Int = 60) = (opt(name) as? String)?.trim()?.takeIf { it.isNotEmpty() && it.length <= max }

        fun items(state: JSONObject, words: Words): List<Item> = buildList {
            state.optJSONObject("room")?.let { r ->
                val code = r.text("code")?.takeIf { Room.CODE.matches(it) } ?: return@let
                val (short, long) = words.room(r.text("title") ?: code)
                add(Item("room", short, long, Room.back(code), R.drawable.ic_shortcut_friends))
            }
            state.optJSONObject("cup")?.let { c ->
                val title = c.text("title") ?: return@let
                val (short, long) = words.cup(title, c.optInt("race", 1), c.optInt("races", 4))
                add(Item("cup", short, long, "?go=cup", R.drawable.ic_shortcut_cup))
            }
            state.optJSONObject("track")?.let { t ->
                val id = t.text("id")?.takeIf { TRACK.matches(it) } ?: return@let
                val best = (t.opt("best") as? Number)?.toDouble()?.takeIf { it.isFinite() && it > 0 && it < 3600 }?.let(::time)
                val (short, long) = words.trial(t.text("name") ?: return@let, best)
                add(Item("trial", short, long, "?go=trial&track=$id", R.drawable.ic_shortcut_trial))
            }
        }.take(MAX)

        /** 83.456 -> "1:23.456", as the game writes a time. */
        fun time(seconds: Double): String {
            val ms = Math.round(seconds * 1000)
            return "%d:%02d.%03d".format(java.util.Locale.ROOT, ms / 60000, ms / 1000 % 60, ms % 1000)
        }
    }
}
