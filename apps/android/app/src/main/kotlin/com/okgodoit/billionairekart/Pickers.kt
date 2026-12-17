package com.okgodoit.billionairekart

import android.app.Activity
import android.content.Intent
import android.media.MediaRouter2
import android.os.Build
import android.provider.Settings
import android.util.Log

/**
 * `system.open {what}`: the system's own screens for what the game cannot do itself. Each is offered as the capability
 * `system.<what>` where this device has it.
 * - `soundOutput`: where the sound goes (Android 14): the phone, headphones, or a speaker.
 * - `bluetooth`: pair a controller.
 */
class Pickers(private val activity: Activity, form: String) {
    val offered: List<String> = buildList {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && form != "tv") add("soundOutput")
        if (bluetooth.resolveActivity(activity.packageManager) != null) add("bluetooth")
    }

    fun open(what: String): Boolean = what in offered && try {
        if (what == "soundOutput") Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && MediaRouter2.getInstance(activity).showSystemOutputSwitcher()
        else { activity.startActivity(bluetooth); true }
    } catch (e: Exception) { Log.w("BKShell", "system.open $what: ${e.message}"); false }

    private val bluetooth get() = Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
}
