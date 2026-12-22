package com.okgodoit.billionairekart

import java.util.Locale

/** Android 16 can add an explicit Unicode "ms" to the system locale. ICU's regional
 * default would be a weaker signal and cannot tell us whether the user chose it. */
fun chosenUnits(locale: Locale): String? = when (val ms = locale.getUnicodeLocaleType("ms")) {
    "metric", "ussystem", "uksystem" -> ms
    else -> null
}

private val REGION = Regex("[A-Z]{2}")
private fun country(code: String?) = code?.uppercase(Locale.ROOT)?.takeIf { REGION.matches(it) && it != "ZZ" }

private fun overrideRegion(locale: Locale): String? {
    val rg = locale.getUnicodeLocaleType("rg") ?: return null
    return if (rg.endsWith("zzzz")) country(rg.dropLast(4)) else null
}

/** The UI can use a different language from the system's regional preferences. Retain
 * the order of the app's preferences and keep only the primary locales as unit signals. */
data class LocaleHints(val languages: List<String>, val units: String?, val region: String?, val regionOverride: String?)

fun localeHints(app: List<Locale>, system: List<Locale>, format: Locale): LocaleHints {
    val languages = (app + system).map { it.stripExtensions().toLanguageTag() }.distinct()
    val settings = listOfNotNull(system.firstOrNull(), format, app.firstOrNull()).distinct()
    return LocaleHints(languages,
        settings.firstNotNullOfOrNull(::chosenUnits),
        settings.firstNotNullOfOrNull { country(it.country) },
        settings.firstNotNullOfOrNull(::overrideRegion))
}
