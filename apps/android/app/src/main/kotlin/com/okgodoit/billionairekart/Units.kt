package com.okgodoit.billionairekart

import java.util.Locale

/**
 * The measurement system the player chose in Android's regional preferences ("metric", "ussystem", or "uksystem"), for
 * `BKShell.units`. Null when they chose none, or Android is too old to ask; the game then goes by the time zone.
 */
fun chosenUnits(locale: Locale = Locale.getDefault()): String? = locale.getUnicodeLocaleType("ms")
